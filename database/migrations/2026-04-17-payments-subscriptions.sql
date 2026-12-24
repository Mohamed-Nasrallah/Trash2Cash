USE Trash2Cash;
GO

IF OBJECT_ID('dbo.Payments', 'U') IS NULL
BEGIN
  CREATE TABLE Payments (
    payment_id INT IDENTITY(1,1) PRIMARY KEY,
    user_id INT NOT NULL,
    plan_id INT NOT NULL,
    amount DECIMAL(10,2) NOT NULL CHECK (amount >= 0),
    currency NVARCHAR(10) NOT NULL DEFAULT 'EGP',
    payment_method NVARCHAR(40) NOT NULL DEFAULT 'card',
    card_last4 NVARCHAR(4) NULL,
    cardholder_name NVARCHAR(160) NULL,
    status NVARCHAR(40) NOT NULL DEFAULT 'completed',
    transaction_reference NVARCHAR(120) NOT NULL UNIQUE,
    created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_Payments_Users FOREIGN KEY (user_id) REFERENCES Users(user_id),
    CONSTRAINT FK_Payments_Plans FOREIGN KEY (plan_id) REFERENCES Plans(plan_id)
  );
END
GO

IF OBJECT_ID('dbo.Subscriptions', 'U') IS NULL
BEGIN
  CREATE TABLE Subscriptions (
    subscription_id INT IDENTITY(1,1) PRIMARY KEY,
    user_id INT NOT NULL,
    plan_id INT NOT NULL,
    payment_id INT NULL,
    status NVARCHAR(40) NOT NULL DEFAULT 'active',
    started_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    ended_at DATETIME2 NULL,
    created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_Subscriptions_Users FOREIGN KEY (user_id) REFERENCES Users(user_id),
    CONSTRAINT FK_Subscriptions_Plans FOREIGN KEY (plan_id) REFERENCES Plans(plan_id),
    CONSTRAINT FK_Subscriptions_Payments FOREIGN KEY (payment_id) REFERENCES Payments(payment_id)
  );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Payments_UserCreated' AND object_id = OBJECT_ID('dbo.Payments'))
BEGIN
  CREATE INDEX IX_Payments_UserCreated ON Payments(user_id, created_at DESC);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Subscriptions_UserStatusStarted' AND object_id = OBJECT_ID('dbo.Subscriptions'))
BEGIN
  CREATE INDEX IX_Subscriptions_UserStatusStarted ON Subscriptions(user_id, status, started_at DESC);
END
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
