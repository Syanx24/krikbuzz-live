CREATE TABLE "ball_archives" (
	"game" integer PRIMARY KEY NOT NULL,
	"first_seq" integer NOT NULL,
	"last_seq" integer NOT NULL,
	"gzip_base64" text NOT NULL,
	CONSTRAINT "ball_archives_last_seq_unique" UNIQUE("last_seq")
);
