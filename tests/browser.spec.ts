import { test,expect } from '@playwright/test'
import { once } from 'node:events'
import { createApp } from '../server/app.ts'

test('a fan signs in, predicts, chats and asks, then reloads offline',async({page,context})=>{
  const service=await createApp({path:':memory:',simulate:false})
  try{
    for(let i=0;i<42;i++) service.tick(1)
    service.server.listen(0,'127.0.0.1')
    await once(service.server,'listening')
    const addr=service.server.address()
    if(!addr||typeof addr==='string')throw Error('Missing HTTP address')
    const origin='http://127.0.0.1:'+addr.port
    const errors:Error[]=[]
    page.on('pageerror',e=>errors.push(e))
    await page.goto(origin)
    await expect(page.locator('.live')).toHaveText('Live')
    for (const width of [1440,850,390,320,412]){
      await page.setViewportSize({width,height:844})
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
    }
    await page.getByRole('button',{name:'Sign in'}).click()
    await page.getByText('New here? Create account').click()
    await page.getByLabel('Display name').fill('Test fan')
    await page.getByLabel('Email').fill('browser@example.test')
    await page.getByLabel('Password').fill('only-for-this-test')
    await page.getByRole('button',{name:'Create account'}).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('button',{name:'6–10'}).click()
    await page.getByRole('button',{name:'Lock prediction'}).click()
    await expect(page.getByRole('button',{name:'Prediction locked'})).toBeDisabled()
    const over=service.db.last()!.over+1
    while(service.db.last()!.over<over || !service.db.last()!.endOver) service.tick(1)
    await page.getByRole('button',{name:'Leaderboard'}).click()
    await expect(page.getByRole('dialog')).toContainText('Test fan (you)')
    await expect(page.getByRole('dialog').locator('tbody td:last-child')).toHaveText('10')
    await page.keyboard.press('Escape')
    await page.getByLabel('Chat message').fill('What an over!')
    await page.getByRole('button',{name:'Send message'}).click()
    await expect(page.getByRole('log')).toContainText('What an over!')
    await page.getByRole('button',{name:'Ask the match'}).click()
    await page.getByText('Who is the top scorer?').click()
    await expect(page.getByRole('status')).toContainText('leads this innings')
    await page.keyboard.press('Escape')
    await page.getByRole('button',{name:'Scorecard'}).click()
    await expect(page.getByText('Batting')).toBeVisible()
    const score=await page.locator('.activeTeam strong').innerText()
    await page.evaluate(async()=>{await navigator.serviceWorker.ready})
    await context.setOffline(true)
    await page.reload({waitUntil:'domcontentloaded'})
    await expect(page.locator('.activeTeam strong')).toHaveText(score)
    await expect(page.getByText('Batting')).toBeVisible()
    await expect(page.getByRole('status')).toContainText('saved scores')
    service.tick(4)
    await context.setOffline(false)
    await expect(page.locator('.live')).toHaveText('Live',{timeout:12000})
    await expect(page.locator('.activeTeam strong')).not.toHaveText(score)
    expect(errors).toEqual([])
  }finally{
    await context.close()
    await service.close()
  }
})
