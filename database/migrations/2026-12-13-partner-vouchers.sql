USE Trash2Cash;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.Redemptions', 'voucher_code') IS NULL
  ALTER TABLE dbo.Redemptions ADD voucher_code VARCHAR(16) NULL;
IF COL_LENGTH('dbo.Partner_Offers', 'variable_points') IS NULL
  ALTER TABLE dbo.Partner_Offers ADD variable_points BIT NOT NULL DEFAULT 0;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.Redemptions') AND name='UX_Redemptions_Voucher')
  EXEC('CREATE UNIQUE INDEX UX_Redemptions_Voucher ON dbo.Redemptions(voucher_code) WHERE voucher_code IS NOT NULL');
UPDATE Partners SET is_active = 0 WHERE name NOT IN ('Carrefour', 'Hyper One');
UPDATE o SET is_active = 0 FROM Partner_Offers o JOIN Partners p ON p.partner_id=o.partner_id WHERE p.is_active=0;
MERGE Partners AS p
USING (VALUES ('Carrefour'), ('Hyper One')) AS s(name) ON p.name=s.name
WHEN MATCHED THEN UPDATE SET is_active=1
WHEN NOT MATCHED THEN INSERT(name, description, category, is_active) VALUES(s.name, 'Create an in-app voucher for your chosen number of points.', 'Supermarket', 1);
EXEC('INSERT INTO Partner_Offers(partner_id,title,description,points_required,discount_type,is_active,variable_points)
SELECT p.partner_id,''Points voucher'',''Choose how many points to use.'',1,''benefit'',1,1 FROM Partners p
WHERE p.name IN (''Carrefour'', ''Hyper One'') AND NOT EXISTS (SELECT 1 FROM Partner_Offers o WHERE o.partner_id=p.partner_id AND o.variable_points=1)');
COMMIT;
GO

