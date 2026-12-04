CREATE TABLE "market_data_gaps" (
	"id" serial PRIMARY KEY NOT NULL,
	"series_id" text NOT NULL,
	"date" date NOT NULL,
	"base_month" text NOT NULL,
	"reason" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "market_data_gaps_series_date_unique" UNIQUE("series_id","date")
);
