CREATE TABLE "balls" (
	"seq" integer PRIMARY KEY NOT NULL,
	"game" integer NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"text" text NOT NULL,
	"timestamp" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "predictions" (
	"user_id" integer NOT NULL,
	"game" integer NOT NULL,
	"innings" integer NOT NULL,
	"over" integer NOT NULL,
	"bucket" text NOT NULL,
	"points" integer,
	CONSTRAINT "predictions_user_id_game_innings_over_pk" PRIMARY KEY("user_id","game","innings","over"),
	CONSTRAINT "valid_bucket" CHECK ("predictions"."bucket" in ('0-5','6-10','11+'))
);
--> statement-breakpoint
CREATE TABLE "push" (
	"endpoint" text PRIMARY KEY NOT NULL,
	"subscription" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quota" (
	"user_id" integer NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"digest" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"expires" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "summaries" (
	"game" integer NOT NULL,
	"innings" integer NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "summaries_game_innings_pk" PRIMARY KEY("game","innings")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"hash" text NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "valid_role" CHECK ("users"."role" in ('admin','fan'))
);
--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "game_history" ON "balls" USING btree ("game","seq");--> statement-breakpoint
CREATE INDEX "outstanding" ON "predictions" USING btree ("game","innings","over") WHERE "predictions"."points" is null;--> statement-breakpoint
CREATE INDEX "quota_expiry" ON "quota" USING btree ("at");--> statement-breakpoint
CREATE INDEX "session_expiry" ON "sessions" USING btree ("expires");