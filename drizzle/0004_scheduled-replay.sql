ALTER TABLE "balls" ADD COLUMN "pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "pending_delivery" ON "balls" USING btree ("seq") WHERE "balls"."pending";