CREATE TABLE "specials" (
	"user_id" integer NOT NULL,
	"game" integer NOT NULL,
	"innings" integer NOT NULL,
	"market" text NOT NULL,
	"seq" integer NOT NULL,
	"question" jsonb NOT NULL,
	"choice" integer NOT NULL,
	"result" integer,
	"points" integer,
	CONSTRAINT "specials_user_id_game_innings_market_pk" PRIMARY KEY("user_id","game","innings","market")
);
--> statement-breakpoint
ALTER TABLE "chat" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "deleted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "profile" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "specials" ADD CONSTRAINT "specials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "specials_open" ON "specials" USING btree ("game","innings") WHERE "specials"."points" is null;--> statement-breakpoint
CREATE INDEX "chat_owner" ON "chat" USING btree ("user_id");