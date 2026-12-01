import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const empireMembers = sqliteTable("empire_members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  dateOfBirth: text("date_of_birth"),
  address: text("address").notNull(),
  phone: text("phone").notNull(),
  email: text("email").notNull(),
  membershipType: text("membership_type", {
    enum: ["Full member", "Junior member", "Social member", "RIP"],
  }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const empireCommittee = sqliteTable("empire_committee", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  role: text("role").notNull(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  sortOrder: integer("sort_order").notNull(),
  createdAt: text("created_at").notNull(),
});

export const empireCommitteeMeta = sqliteTable("empire_committee_meta", {
  id: integer("id").primaryKey(),
  seededAt: text("seeded_at").notNull(),
});

export const empireBookings = sqliteTable(
  "empire_bookings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    bookingDate: text("booking_date").notNull(),
    rinkNumber: integer("rink_number").notNull(),
    timeSlot: text("time_slot").notNull(),
    bookingName: text("booking_name").notNull(),
    fixtureKey: text("fixture_key"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("empire_bookings_slot_unique").on(
      table.bookingDate,
      table.rinkNumber,
      table.timeSlot,
    ),
  ],
);

export const empireFixtures = sqliteTable(
  "empire_fixtures",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    fixtureDate: text("fixture_date").notNull(),
    startTime: text("start_time").notNull(),
    opponent: text("opponent").notNull(),
    competition: text("competition").notNull(),
    rinkCount: integer("rink_count").notNull(),
    rinksJson: text("rinks_json").notNull(),
    timeSlot: text("time_slot").notNull(),
    bookingKey: text("booking_key").notNull().unique(),
    resultText: text("result_text"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("idx_empire_fixtures_date").on(table.fixtureDate),
    uniqueIndex("empire_fixtures_unique_match").on(
      table.fixtureDate,
      table.startTime,
      table.opponent,
      table.competition,
    ),
  ],
);

export const empireUploads = sqliteTable("empire_uploads", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  category: text("category", {
    enum: ["team_sheet", "club_document", "players_required"],
  }).notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  fileName: text("file_name").notNull(),
  objectKey: text("object_key").notNull(),
  contentType: text("content_type").notNull(),
  createdAt: text("created_at").notNull(),
});

export const empireTeamSheets = sqliteTable(
  "empire_team_sheets",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    opponent: text("opponent").notNull(),
    competition: text("competition").notNull(),
    matchDate: text("match_date").notNull(),
    rinkCount: integer("rink_count").notNull(),
    rinksJson: text("rinks_json").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("idx_empire_team_sheets_date").on(table.matchDate)],
);

export const empireNews = sqliteTable("empire_news", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  body: text("body").notNull(),
  category: text("category").notNull(),
  accent: text("accent").notNull(),
  emoji: text("emoji").notNull(),
  publishedAt: text("published_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const empireNewsAssets = sqliteTable("empire_news_assets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  newsId: integer("news_id").notNull().unique(),
  objectKey: text("object_key").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  createdAt: text("created_at").notNull(),
});

export const empireSponsors = sqliteTable("empire_sponsors", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  website: text("website").notNull(),
  logoObjectKey: text("logo_object_key").notNull(),
  logoFileName: text("logo_file_name").notNull(),
  logoContentType: text("logo_content_type").notNull(),
  createdAt: text("created_at").notNull(),
});

export const empireGalleryAlbums = sqliteTable("empire_gallery_albums", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const empireGalleryPhotos = sqliteTable(
  "empire_gallery_photos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    albumId: integer("album_id").notNull(),
    objectKey: text("object_key").notNull(),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    sortOrder: integer("sort_order").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("idx_empire_gallery_photos_album_sort").on(table.albumId, table.sortOrder)],
);
