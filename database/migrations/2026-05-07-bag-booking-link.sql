-- 2026-05-07: link Bags to Bookings, add booking/bag lifecycle support
-- Run once against the Trash2Cash database (safe to re-run).
USE Trash2Cash;
GO

IF COL_LENGTH('Bags', 'booking_id') IS NULL
BEGIN
  ALTER TABLE Bags ADD booking_id INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_Bags_Bookings')
BEGIN
  ALTER TABLE Bags
    ADD CONSTRAINT FK_Bags_Bookings FOREIGN KEY (booking_id) REFERENCES Bookings(booking_id);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Bags_Booking' AND object_id = OBJECT_ID('Bags'))
BEGIN
  CREATE INDEX IX_Bags_Booking ON Bags(booking_id);
END
GO

-- Points are now credited when a booking is completed, so bags start as 'pending'.
-- Existing bags already had their points credited, so mark them accordingly.
UPDATE Bags SET status = 'credited' WHERE status = 'submitted';
GO

-- Remember whether a booking's points were already credited (prevents double credit).
IF COL_LENGTH('Bookings', 'points_credited') IS NULL
BEGIN
  ALTER TABLE Bookings ADD points_credited BIT NOT NULL CONSTRAINT DF_Bookings_PointsCredited DEFAULT 0;
END
GO

-- Existing completed bookings had no linked bags, so nothing to credit.
UPDATE Bookings SET points_credited = 1 WHERE status = 'completed';
GO
