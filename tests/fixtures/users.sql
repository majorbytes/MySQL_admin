-- Accounts used by the end-to-end tests. Run as root after seed.sql.
CREATE USER IF NOT EXISTS 'admin'@'%' IDENTIFIED BY 'demo-pass';
GRANT ALL PRIVILEGES ON *.* TO 'admin'@'%' WITH GRANT OPTION;
CREATE USER IF NOT EXISTS 'store_app'@'localhost' IDENTIFIED BY 'store-pass';
GRANT SELECT, INSERT, UPDATE, DELETE ON summit_store.* TO 'store_app'@'localhost';
CREATE USER IF NOT EXISTS 'reporting'@'%' IDENTIFIED BY 'rep-pass';
GRANT SELECT ON summit_store.* TO 'reporting'@'%';
CREATE USER IF NOT EXISTS 'old_intern'@'%' IDENTIFIED BY 'intern-pass' ACCOUNT LOCK;
