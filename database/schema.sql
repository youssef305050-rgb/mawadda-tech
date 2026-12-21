SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS mawadda_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE mawadda_db;

-- 1) جدول الأعضاء
CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_code VARCHAR(32) NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
  gender ENUM('male', 'female') NOT NULL,
  birth_date DATE NOT NULL,
  marital_status VARCHAR(40) NOT NULL DEFAULT 'single',
  governorate VARCHAR(60) NOT NULL,
  city VARCHAR(80) NOT NULL,
  education_level VARCHAR(60) NULL,
  job_title VARCHAR(120) NULL,
  monthly_income_tier VARCHAR(60) NULL,
  bio TEXT NULL,
  avatar_path VARCHAR(500) NULL,
  avatar_visibility VARCHAR(40) NOT NULL DEFAULT 'matches_only',
  is_email_verified TINYINT(1) NOT NULL DEFAULT 0,
  is_identity_verified TINYINT(1) NOT NULL DEFAULT 0,
  is_vip TINYINT(1) NOT NULL DEFAULT 0,
  is_banned TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_member_code (member_code),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_phone (phone),
  KEY idx_users_location (governorate, city),
  KEY idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2) طلبات توثيق الهوية الرسمية (KYC)
CREATE TABLE IF NOT EXISTS identity_verifications (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  national_id_hash VARCHAR(128) NOT NULL,
  national_id_enc TEXT NOT NULL,
  national_id_last4 VARCHAR(4) NOT NULL,
  id_card_front_path VARCHAR(255) NOT NULL,
  id_card_back_path VARCHAR(255) NOT NULL,
  medical_cert_path VARCHAR(255) NULL,
  criminal_record_path VARCHAR(255) NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  admin_notes TEXT NULL,
  submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_kyc_user (user_id),
  KEY idx_kyc_nid_hash (national_id_hash),
  KEY idx_kyc_status (status),
  CONSTRAINT fk_kyc_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3) المستشارون الأسريون
CREATE TABLE IF NOT EXISTS counselors (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(140) NOT NULL,
  center_name VARCHAR(160) NULL,
  specialty VARCHAR(160) NOT NULL,
  governorate VARCHAR(60) NOT NULL,
  bio TEXT NULL,
  session_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  meeting_platform VARCHAR(40) NOT NULL DEFAULT 'jitsi',
  rating_avg DECIMAL(3, 2) NOT NULL DEFAULT 0.00,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_counselors_gov (governorate),
  KEY idx_counselors_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4) مزودو خدمات الزواج والمأذونون
CREATE TABLE IF NOT EXISTS service_providers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  category VARCHAR(60) NOT NULL,
  name VARCHAR(160) NOT NULL,
  governorate VARCHAR(60) NOT NULL,
  city VARCHAR(100) NULL,
  price_range_min DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  price_range_max DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  platform_discount_pct DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  license_number VARCHAR(80) NULL,
  phone VARCHAR(30) NOT NULL,
  description TEXT NULL,
  rating_avg DECIMAL(3, 2) NOT NULL DEFAULT 0.00,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_providers_cat_gov (category, governorate),
  KEY idx_providers_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5) المحادثات الثنائية (فريدة لكل زوج من الأعضاء)
CREATE TABLE IF NOT EXISTS conversations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_one_id INT UNSIGNED NOT NULL,
  user_two_id INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_conversation_pair (user_one_id, user_two_id),
  CONSTRAINT fk_conv_user_one FOREIGN KEY (user_one_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_conv_user_two FOREIGN KEY (user_two_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6) الرسائل الخاصة المشفّرة (AES-256-GCM)
CREATE TABLE IF NOT EXISTS direct_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id INT UNSIGNED NOT NULL,
  sender_id INT UNSIGNED NOT NULL,
  cipher_text LONGTEXT NOT NULL,
  iv VARCHAR(64) NOT NULL,
  auth_tag VARCHAR(64) NOT NULL,
  is_flagged TINYINT(1) NOT NULL DEFAULT 0,
  flag_reason VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dm_conv_created (conversation_id, created_at),
  KEY idx_dm_flagged (is_flagged),
  CONSTRAINT fk_dm_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT fk_dm_sender FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7) طلبات ترقية VIP
CREATE TABLE IF NOT EXISTS vip_requests (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  plan_name VARCHAR(80) NOT NULL,
  amount DECIMAL(10, 2) NOT NULL DEFAULT 199.00,
  payment_method VARCHAR(40) NOT NULL DEFAULT 'vodafone_cash',
  receipt_path VARCHAR(255) NOT NULL,
  ai_check_status VARCHAR(40) NOT NULL DEFAULT 'not_checked',
  ai_check_notes TEXT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_vip_user (user_id),
  KEY idx_vip_status (status),
  CONSTRAINT fk_vip_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8) البلاغات
CREATE TABLE IF NOT EXISTS reports (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  reporter_id INT UNSIGNED NOT NULL,
  reported_user_id INT UNSIGNED NOT NULL,
  reason VARCHAR(120) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'open',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_reports_status (status),
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_target FOREIGN KEY (reported_user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9) سجل عمليات الإدارة
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id INT UNSIGNED NOT NULL,
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(60) NULL,
  target_id INT UNSIGNED NULL,
  details TEXT NULL,
  ip_address VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_action (action),
  CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;