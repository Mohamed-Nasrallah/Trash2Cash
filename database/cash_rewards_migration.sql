USE Trash2Cash;
GO

IF COL_LENGTH('dbo.Users', 'cash_balance') IS NULL
BEGIN
  ALTER TABLE dbo.Users
  ADD cash_balance DECIMAL(10,2) NOT NULL
      CONSTRAINT DF_Users_CashBalance DEFAULT 0
      CONSTRAINT CK_Users_CashBalance CHECK (cash_balance >= 0);
END
GO

IF OBJECT_ID('dbo.Cash_Transactions', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.Cash_Transactions (
    cash_transaction_id INT IDENTITY(1,1) PRIMARY KEY,
    user_id INT NOT NULL,
    points_redeemed INT NOT NULL CHECK (points_redeemed > 0),
    amount_egp DECIMAL(10,2) NOT NULL CHECK (amount_egp > 0),
    created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_CashTransactions_Users FOREIGN KEY (user_id) REFERENCES dbo.Users(user_id)
  );
END
GO
