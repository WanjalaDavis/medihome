require('dotenv').config();
const db = require('../config/db');

async function hasColumn(table, column) {
  const [rows] = await db.execute(
    'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
    [table, column]
  );
  return rows.length > 0;
}
async function addColumn(table, column, definition) {
  if (!(await hasColumn(table, column))) {
    await db.execute('ALTER TABLE `' + table + '` ADD COLUMN `' + column + '` ' + definition);
    console.log('Added ' + table + '.' + column);
  }
}
async function hasIndex(table, name) {
  const [rows] = await db.execute(
    'SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?',
    [table, name]
  );
  return rows.length > 0;
}
(async () => {
  try {
    const visitColumns = [
      ['patient_latitude','DECIMAL(10,7) NULL'],
      ['patient_longitude','DECIMAL(10,7) NULL'],
      ['location_accuracy_m','DECIMAL(8,2) NULL'],
      ['provider_confirmed_at','DATETIME NULL'],
      ['patient_confirmed_at','DATETIME NULL'],
      ['quoted_distance_km','DECIMAL(8,2) NULL'],
      ['estimated_travel_minutes','SMALLINT UNSIGNED NULL'],
      ['quoted_base_fee','DECIMAL(10,2) NULL'],
      ['quoted_travel_fee','DECIMAL(10,2) NULL'],
      ['quoted_total','DECIMAL(10,2) NULL'],
      ['checkin_latitude','DECIMAL(10,7) NULL'],
      ['checkin_longitude','DECIMAL(10,7) NULL'],
      ['checkin_accuracy_m','DECIMAL(8,2) NULL'],
      ['checked_in_at','DATETIME NULL'],
      ['checked_out_at','DATETIME NULL'],
      ['patient_tracking_consent_at','DATETIME NULL'],
      ['provider_tracking_consent_at','DATETIME NULL']
    ];
    for (const [name, definition] of visitColumns) await addColumn('home_visit_requests', name, definition);
    await db.execute("ALTER TABLE home_visit_requests MODIFY status ENUM('pending','matched','accepted','confirmed','in_progress','completed','cancelled') NOT NULL DEFAULT 'pending'");

    for (const [name, definition] of [
      ['base_latitude','DECIMAL(10,7) NULL'],
      ['base_longitude','DECIMAL(10,7) NULL'],
      ['travel_fee_per_km','DECIMAL(10,2) NOT NULL DEFAULT 0']
    ]) await addColumn('professional_preferences', name, definition);

    await db.execute(`CREATE TABLE IF NOT EXISTS home_visit_location_updates (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      visit_id BIGINT UNSIGNED NOT NULL,
      provider_user_id BIGINT UNSIGNED NOT NULL,
      latitude DECIMAL(10,7) NOT NULL,
      longitude DECIMAL(10,7) NOT NULL,
      accuracy_m DECIMAL(8,2) NULL,
      recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      CONSTRAINT fk_home_visit_location_visit FOREIGN KEY(visit_id) REFERENCES home_visit_requests(id) ON DELETE CASCADE,
      CONSTRAINT fk_home_visit_location_provider FOREIGN KEY(provider_user_id) REFERENCES users(id) ON DELETE CASCADE,
      INDEX idx_home_visit_location_latest(visit_id,recorded_at),
      INDEX idx_home_visit_location_expiry(expires_at)
    ) ENGINE=InnoDB`);

    await db.execute(`CREATE TABLE IF NOT EXISTS home_visit_reports (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      visit_id BIGINT UNSIGNED NOT NULL,
      provider_user_id BIGINT UNSIGNED NOT NULL,
      clinical_summary TEXT NOT NULL,
      care_provided TEXT NOT NULL,
      recommendations TEXT NULL,
      follow_up_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_home_visit_report_visit(visit_id),
      CONSTRAINT fk_home_visit_report_visit FOREIGN KEY(visit_id) REFERENCES home_visit_requests(id) ON DELETE CASCADE,
      CONSTRAINT fk_home_visit_report_provider FOREIGN KEY(provider_user_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB`);

    await db.execute(`CREATE TABLE IF NOT EXISTS home_visit_feedback (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      visit_id BIGINT UNSIGNED NOT NULL,
      patient_id BIGINT UNSIGNED NOT NULL,
      rating TINYINT UNSIGNED NOT NULL,
      comment VARCHAR(1200) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_home_visit_feedback_visit(visit_id),
      CONSTRAINT chk_home_visit_feedback_rating CHECK(rating BETWEEN 1 AND 5),
      CONSTRAINT fk_home_visit_feedback_visit FOREIGN KEY(visit_id) REFERENCES home_visit_requests(id) ON DELETE CASCADE,
      CONSTRAINT fk_home_visit_feedback_patient FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB`);

    await db.execute(`CREATE TABLE IF NOT EXISTS home_visit_events (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      visit_id BIGINT UNSIGNED NOT NULL,
      actor_user_id BIGINT UNSIGNED NULL,
      event_type VARCHAR(60) NOT NULL,
      event_note VARCHAR(500) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_home_visit_events_visit(visit_id,created_at),
      CONSTRAINT fk_home_visit_event_visit FOREIGN KEY(visit_id) REFERENCES home_visit_requests(id) ON DELETE CASCADE,
      CONSTRAINT fk_home_visit_event_actor FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB`);

    if (!(await hasIndex('home_visit_requests','idx_home_visit_status_location'))) {
      await db.execute('CREATE INDEX idx_home_visit_status_location ON home_visit_requests(status,preferred_at)');
    }
    await db.execute('DELETE FROM home_visit_location_updates WHERE expires_at < NOW()');
    console.log('MediHome advanced home-visit dispatch, pricing, confirmations, check-in/out, consent-based tracking, reports and feedback migration complete.');
  } catch (error) {
    console.error('Home-visit upgrade migration failed:', error);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
})();
