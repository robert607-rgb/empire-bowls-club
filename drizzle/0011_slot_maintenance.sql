CREATE TABLE IF NOT EXISTS empire_maintenance_slots (
  booking_date TEXT NOT NULL,
  rink_number INTEGER NOT NULL,
  time_slot TEXT NOT NULL,
  closed INTEGER NOT NULL CHECK(closed IN (0,1)),
  PRIMARY KEY(booking_date,rink_number,time_slot)
);
