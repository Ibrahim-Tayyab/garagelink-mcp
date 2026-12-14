-- Step 05 migration 001: flat staging table with original sample sales data.
-- One row per sale line; customer/product/category details repeated (the
-- "before" design that migration 002 normalizes to 3NF).
DROP TABLE IF EXISTS flat_car_sales;
CREATE TABLE flat_car_sales (
  id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  org_name TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  category_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_kind TEXT NOT NULL CHECK (product_kind IN ('car','part','accessory')),
  unit_price_pkr BIGINT NOT NULL,
  quantity INTEGER NOT NULL,
  order_date DATE NOT NULL,
  sales_rep TEXT NOT NULL
);

INSERT INTO flat_car_sales
  (org_id, org_name, customer_name, customer_phone, customer_city, category_name,
   product_name, product_kind, unit_price_pkr, quantity, order_date, sales_rep) VALUES
('org-clifton','GarageLink Clifton Showroom','Ahmed Raza','0300-1112233','Karachi','Cars','Toyota Corolla Altis 1.8 2024','car',7450000,1,'2026-10-03','Ayesha Khan'),
('org-clifton','GarageLink Clifton Showroom','Fatima Noor','0321-4455667','Karachi','Cars','Honda Civic RS 2023','car',8925000,1,'2026-10-07','Ayesha Khan'),
('org-clifton','GarageLink Clifton Showroom','Bilal Hussain','0333-7788990','Hyderabad','Cars','Suzuki Swift GLX 2024','car',4620000,1,'2026-10-11','Sara Iqbal'),
('org-clifton','GarageLink Clifton Showroom','Ahmed Raza','0300-1112233','Karachi','Accessories','Leather seat covers (Corolla)','accessory',38500,1,'2026-10-03','Ayesha Khan'),
('org-clifton','GarageLink Clifton Showroom','Hassan Ali','0345-1020304','Karachi','Cars','Kia Sportage AWD 2024','car',11800000,1,'2026-10-18','Sara Iqbal'),
('org-clifton','GarageLink Clifton Showroom','Mahnoor Sheikh','0301-5566778','Karachi','Cars','Hyundai Tucson GLS 2024','car',10450000,1,'2026-10-22','Ayesha Khan'),
('org-clifton','GarageLink Clifton Showroom','Fatima Noor','0321-4455667','Karachi','Accessories','Ceramic coating package','accessory',95000,1,'2026-10-25','Sara Iqbal'),
('org-clifton','GarageLink Clifton Showroom','Omar Farooq','0322-9988776','Lahore','Cars','Toyota Corolla Altis 1.8 2024','car',7450000,2,'2026-11-02','Ayesha Khan'),
('org-clifton','GarageLink Clifton Showroom','Zainab Tariq','0334-1212121','Karachi','Cars','Suzuki Alto VXL AGS 2024','car',3085000,1,'2026-11-06','Sara Iqbal'),
('org-clifton','GarageLink Clifton Showroom','Hassan Ali','0345-1020304','Karachi','Tyres','Alloy wheels set 17-inch','accessory',215000,1,'2026-11-09','Ayesha Khan'),
('org-clifton','GarageLink Clifton Showroom','Ali Hamza','0300-7654321','Karachi','Cars','Honda City Aspire 1.5 2024','car',5875000,1,'2026-11-14','Sara Iqbal'),
('org-clifton','GarageLink Clifton Showroom','Mahnoor Sheikh','0301-5566778','Karachi','Accessories','Android infotainment unit 10-inch','accessory',78000,1,'2026-11-20','Ayesha Khan'),
('org-north','GarageLink North Nazimabad Parts','Usman Tariq','0312-3344556','Karachi','Engine Parts','Brake pads set (Corolla)','part',12500,4,'2026-10-05','Usman Tariq'),
('org-north','GarageLink North Nazimabad Parts','Kamran Shah','0302-6677889','Karachi','Engine Parts','Engine oil 5W-30 4L','part',9800,12,'2026-10-09','Danish Raza'),
('org-north','GarageLink North Nazimabad Parts','Shahid Mehmood','0335-9090909','Karachi','Tyres','Tyre 195/65 R15 (each)','part',28500,8,'2026-10-15','Usman Tariq'),
('org-north','GarageLink North Nazimabad Parts','Usman Tariq','0312-3344556','Karachi','Engine Parts','Air filter (Civic)','part',4200,6,'2026-10-21','Danish Raza'),
('org-north','GarageLink North Nazimabad Parts','Naveed Akhtar','0346-1357911','Sukkur','Engine Parts','Clutch plate kit (Swift)','part',34000,2,'2026-10-28','Usman Tariq'),
('org-north','GarageLink North Nazimabad Parts','Kamran Shah','0302-6677889','Karachi','Tyres','Tyre 195/65 R15 (each)','part',28500,4,'2026-11-03','Danish Raza'),
('org-north','GarageLink North Nazimabad Parts','Imran Siddiqui','0320-2468012','Karachi','Engine Parts','Brake pads set (Corolla)','part',12500,6,'2026-11-08','Usman Tariq'),
('org-north','GarageLink North Nazimabad Parts','Shahid Mehmood','0335-9090909','Karachi','Accessories','Car battery 65Ah','part',31000,3,'2026-11-12','Danish Raza'),
('org-north','GarageLink North Nazimabad Parts','Naveed Akhtar','0346-1357911','Sukkur','Engine Parts','Engine oil 5W-30 4L','part',9800,20,'2026-11-17','Usman Tariq'),
('org-north','GarageLink North Nazimabad Parts','Imran Siddiqui','0320-2468012','Karachi','Engine Parts','Shock absorber pair (City)','part',46000,2,'2026-11-21','Danish Raza'),
('org-north','GarageLink North Nazimabad Parts','Usman Tariq','0312-3344556','Karachi','Cars','Suzuki Mehran VX 2019 (used)','car',1350000,1,'2026-11-25','Usman Tariq'),
('org-north','GarageLink North Nazimabad Parts','Kamran Shah','0302-6677889','Karachi','Accessories','LED headlight bulbs pair','accessory',8500,5,'2026-11-28','Danish Raza');
