USE Trash2Cash;
GO

MERGE Plans AS target
USING (VALUES
  ('Starter', 6, 6.00, 0.00, 0.00, 'Flexible pickups, standard rewards, app tracking', 1),
  ('Plus', 14, 10.00, 149.00, 8.00, 'More bags, higher weight limits, bonus points, priority slots', 1),
  ('Impact Pro', 30, 18.00, 299.00, 15.00, 'High-volume recycling, best point multiplier, priority routing', 1)
) AS source (name, monthly_bag_limit, max_weight_per_bag, price, bonus_percentage, benefits, is_active)
ON target.name = source.name
WHEN MATCHED THEN UPDATE SET
  monthly_bag_limit = source.monthly_bag_limit,
  max_weight_per_bag = source.max_weight_per_bag,
  price = source.price,
  bonus_percentage = source.bonus_percentage,
  benefits = source.benefits,
  is_active = source.is_active,
  updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN
  INSERT (name, monthly_bag_limit, max_weight_per_bag, price, bonus_percentage, benefits, is_active)
  VALUES (source.name, source.monthly_bag_limit, source.max_weight_per_bag, source.price, source.bonus_percentage, source.benefits, source.is_active);
GO

MERGE Categories AS target
USING (VALUES
  ('Plastic', 12.00, 1),
  ('Paper', 8.00, 1),
  ('Metal', 22.00, 1),
  ('Glass', 10.00, 1),
  ('Electronics', 35.00, 1),
  ('Organic Compost', 6.00, 1)
) AS source (name, points_per_kg, is_active)
ON target.name = source.name
WHEN MATCHED THEN UPDATE SET points_per_kg = source.points_per_kg, is_active = source.is_active, updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN INSERT (name, points_per_kg, is_active) VALUES (source.name, source.points_per_kg, source.is_active);
GO

MERGE Service_Areas AS target
USING (VALUES
  ('New Cairo', 'Cairo', 1, 20.00),
  ('Nasr City', 'Cairo', 1, 15.00),
  ('Dokki', 'Giza', 1, 18.00),
  ('Smouha', 'Alexandria', 1, 22.00),
  ('Maadi', 'Cairo', 1, 16.00)
) AS source (area_name, city, is_active, delivery_fee)
ON target.area_name = source.area_name AND target.city = source.city
WHEN MATCHED THEN UPDATE SET is_active = source.is_active, delivery_fee = source.delivery_fee, updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN INSERT (area_name, city, is_active, delivery_fee) VALUES (source.area_name, source.city, source.is_active, source.delivery_fee);
GO

MERGE Trucks AS target
USING (VALUES
  ('T2C-1842', 'Omar Hassan', 'available', 'New Cairo'),
  ('T2C-7721', 'Nour Adel', 'available', 'Nasr City'),
  ('T2C-4420', 'Salma Fathy', 'maintenance', 'Smouha')
) AS source (plate_number, driver_name, current_status, current_area)
ON target.plate_number = source.plate_number
WHEN MATCHED THEN UPDATE SET driver_name = source.driver_name, current_status = source.current_status, current_area = source.current_area, updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN INSERT (plate_number, driver_name, current_status, current_area) VALUES (source.plate_number, source.driver_name, source.current_status, source.current_area);
GO

INSERT INTO Truck_Areas (truck_id, area_id)
SELECT t.truck_id, a.area_id
FROM Trucks t
JOIN Service_Areas a ON
  (t.plate_number = 'T2C-1842' AND a.area_name IN ('New Cairo', 'Maadi')) OR
  (t.plate_number = 'T2C-7721' AND a.area_name IN ('Nasr City', 'Dokki')) OR
  (t.plate_number = 'T2C-4420' AND a.area_name IN ('Smouha'))
WHERE NOT EXISTS (
  SELECT 1 FROM Truck_Areas ta WHERE ta.truck_id = t.truck_id AND ta.area_id = a.area_id
);
GO

MERGE System_Settings AS target
USING (VALUES
  ('minimum_bag_weight_kg', '1'),
  ('bonus_multiple_categories_points', '10'),
  ('bonus_weekly_consistency_points', '20'),
  ('bonus_ideal_weight_points', '5'),
  ('ideal_weight_kg', '5'),
  ('ideal_weight_tolerance_kg', '1'),
  ('co2_saved_kg_per_kg_recycled', '1.8'),
  ('water_saved_liters_per_kg_recycled', '28')
) AS source (setting_key, setting_value)
ON target.setting_key = source.setting_key
WHEN MATCHED THEN UPDATE SET setting_value = source.setting_value, updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN INSERT (setting_key, setting_value) VALUES (source.setting_key, source.setting_value);
GO

MERGE Achievements AS target
USING (VALUES
  ('First Bag', 'Submitted your first recyclable bag.'),
  ('Weekly Hero', 'Recycled consistently within a week.'),
  ('Category Explorer', 'Sorted multiple waste types in one bag.'),
  ('Impact Maker', 'Crossed a meaningful recycled-weight milestone.')
) AS source (title, description)
ON target.title = source.title
WHEN MATCHED THEN UPDATE SET description = source.description
WHEN NOT MATCHED THEN INSERT (title, description) VALUES (source.title, source.description);
GO

/* Partner vouchers are provisioned by the 2026-12-13 migration. */
DECLARE @plusPlan INT = (SELECT plan_id FROM Plans WHERE name = 'Plus');

MERGE Users AS target
USING (VALUES
  ('Trash2Cash Admin', 'admin@trash2cash.local', '+201000000001', 'Trash2Cash HQ', '$2a$12$LxKXtpKHzm4VJf6nkGqeB.A9lRxH5m7I9K8/QcB3bpLUsz7hCv2v2', 'admin', @plusPlan, 0, 'active')
) AS source (full_name, email, phone, address, password_hash, role, plan_id, total_points, status)
ON target.email = source.email
WHEN MATCHED THEN UPDATE SET
  full_name = source.full_name,
  phone = source.phone,
  address = source.address,
  password_hash = source.password_hash,
  role = source.role,
  plan_id = source.plan_id,
  status = source.status
WHEN NOT MATCHED THEN
  INSERT (full_name, email, phone, address, password_hash, role, plan_id, total_points, status)
  VALUES (source.full_name, source.email, source.phone, source.address, source.password_hash, source.role, source.plan_id, source.total_points, source.status);
GO

INSERT INTO Subscriptions (user_id, plan_id, payment_id, status, started_at)
SELECT u.user_id, u.plan_id, NULL, 'active', u.created_at
FROM Users u
WHERE u.plan_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM Subscriptions s
    WHERE s.user_id = u.user_id
      AND s.plan_id = u.plan_id
      AND s.status = 'active'
  );
GO
