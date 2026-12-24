USE Trash2Cash;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID('dbo.CK_Users_TotalPoints', 'C') IS NULL
  ALTER TABLE dbo.Users WITH CHECK ADD CONSTRAINT CK_Users_TotalPoints CHECK (total_points >= 0);

IF OBJECT_ID('dbo.CK_Bags_Status', 'C') IS NULL
  ALTER TABLE dbo.Bags WITH CHECK ADD CONSTRAINT CK_Bags_Status CHECK (status IN ('pending', 'credited', 'cancelled'));

IF OBJECT_ID('dbo.CK_Bookings_Status', 'C') IS NULL
  ALTER TABLE dbo.Bookings WITH CHECK ADD CONSTRAINT CK_Bookings_Status CHECK (status IN ('scheduled', 'assigned', 'on_the_way', 'completed', 'cancelled'));

IF OBJECT_ID('dbo.CK_Bookings_PickupTime', 'C') IS NULL
  ALTER TABLE dbo.Bookings WITH CHECK ADD CONSTRAINT CK_Bookings_PickupTime CHECK (DATALENGTH(pickup_time) IN (5, 8) AND pickup_time LIKE '[0-2][0-9]:[0-5][0-9]%' AND TRY_CONVERT(TIME(0), pickup_time) IS NOT NULL AND (DATALENGTH(pickup_time) = 5 OR pickup_time LIKE '[0-2][0-9]:[0-5][0-9]:[0-5][0-9]'));

IF OBJECT_ID('dbo.CK_Trucks_Status', 'C') IS NULL
  ALTER TABLE dbo.Trucks WITH CHECK ADD CONSTRAINT CK_Trucks_Status CHECK (current_status IN ('available', 'assigned', 'maintenance'));

IF OBJECT_ID('dbo.CK_Redemptions_Status', 'C') IS NULL
  ALTER TABLE dbo.Redemptions WITH CHECK ADD CONSTRAINT CK_Redemptions_Status CHECK (status IN ('pending', 'confirmed', 'fulfilled', 'cancelled'));

IF OBJECT_ID('dbo.CK_PartnerOffers_Discount', 'C') IS NULL
  ALTER TABLE dbo.Partner_Offers WITH CHECK ADD CONSTRAINT CK_PartnerOffers_Discount CHECK (discount_type IN ('percentage', 'fixed', 'coupon', 'benefit', 'service') AND (discount_value IS NULL OR discount_value >= 0) AND (discount_type NOT IN ('percentage', 'fixed') OR (discount_value IS NOT NULL AND discount_value > 0 AND (discount_type <> 'percentage' OR discount_value <= 100))));

IF OBJECT_ID('dbo.CK_Subscriptions_Status', 'C') IS NULL
  ALTER TABLE dbo.Subscriptions WITH CHECK ADD CONSTRAINT CK_Subscriptions_Status CHECK (status IN ('active', 'inactive'));

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'UX_Subscriptions_OneActive' AND object_id = OBJECT_ID('dbo.Subscriptions')
)
  CREATE UNIQUE INDEX UX_Subscriptions_OneActive ON dbo.Subscriptions(user_id) WHERE status = 'active';

COMMIT;
GO
