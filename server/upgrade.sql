ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS mfa_secret text;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS mfa_pending text;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS mfa_pending_at timestamptz;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS mfa_last_step bigint;
UPDATE accounts SET email_verified_at=coalesce(email_verified_at,created_at) WHERE role='admin';

CREATE TABLE IF NOT EXISTS account_tokens (
 token_hash text PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 purpose text NOT NULL CHECK(purpose IN ('verify','reset')),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_tokens_account_idx ON account_tokens(account_id,purpose);
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS lifecycle text NOT NULL DEFAULT 'active' CHECK(lifecycle IN ('active','revoked'));
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS activated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS authorization_note text;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS renewal_revision integer NOT NULL DEFAULT 0;
UPDATE vehicles SET activated_at=created_at WHERE activated_at>created_at AND authorization_note IS NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_email text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS auto_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS renewal_revision integer NOT NULL DEFAULT 0;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'manual' CHECK(kind IN ('manual','renewal'));
ALTER TABLE payments ADD COLUMN IF NOT EXISTS renewal_period_end timestamptz;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS service_from timestamptz;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS service_until timestamptz;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check CHECK(status IN ('pending','paid','failed','refunded','review'));
CREATE UNIQUE INDEX IF NOT EXISTS renewal_once_idx ON payments(vehicle_id,renewal_period_end,mode) WHERE kind='renewal';
CREATE TABLE IF NOT EXISTS auto_renewals (
 vehicle_id uuid PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES accounts(id),
 mode text NOT NULL CHECK(mode IN ('test','live')),
 plan text NOT NULL,
 amount integer NOT NULL CHECK(amount>0),
 payer_email text NOT NULL,
 encrypted_authorization text NOT NULL,
 card_label text,
 consent_at timestamptz NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 next_charge_at timestamptz NOT NULL,
 pending_reference text REFERENCES payments(reference),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS renewal_due_idx ON auto_renewals(next_charge_at) WHERE enabled;
CREATE TABLE IF NOT EXISTS payment_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reference text NOT NULL REFERENCES payments(reference),
 kind text NOT NULL CHECK(kind IN ('refund','dispute','reconciliation')),
 reason text NOT NULL,
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','processing','processed','rejected','review')),
 provider_ref text,
 created_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz,
 UNIQUE(reference,kind)
);
CREATE TABLE IF NOT EXISTS push_devices (
 token text PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 platform text NOT NULL CHECK(platform IN ('android','ios')),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tracker_alerts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 provider_event_id bigint NOT NULL,
 vehicle_id uuid NOT NULL REFERENCES vehicles(id),
 account_id uuid NOT NULL REFERENCES accounts(id),
 type text NOT NULL,
 event_at timestamptz NOT NULL,
 read_at timestamptz,
 push_state text NOT NULL DEFAULT 'pending' CHECK(push_state IN ('pending','sent','skipped','review')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(provider_event_id,vehicle_id,account_id)
);
CREATE INDEX IF NOT EXISTS tracker_alerts_customer ON tracker_alerts(account_id,created_at DESC);
CREATE TABLE IF NOT EXISTS privacy_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES accounts(id),
 kind text NOT NULL CHECK(kind IN ('export','erasure','correction')),
 detail text NOT NULL DEFAULT '',
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','resolved','rejected')),
 created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE payment_reviews ADD COLUMN IF NOT EXISTS provider_id text;
CREATE TABLE IF NOT EXISTS service_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES accounts(id),
 kind text NOT NULL CHECK(kind IN ('installation','support')),
 subject text NOT NULL,
 details text NOT NULL,
 state text NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','scheduled','in-progress','resolved','cancelled')),
 appointment_at timestamptz,
 assignment text,
 created_at timestamptz NOT NULL DEFAULT now()
);
