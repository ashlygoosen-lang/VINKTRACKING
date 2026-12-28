CREATE TABLE IF NOT EXISTS accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text UNIQUE NOT NULL CHECK (email=lower(email)),
 password_hash text NOT NULL,
 name text NOT NULL,
 role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash text PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions(account_id);
CREATE TABLE IF NOT EXISTS vehicles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES accounts(id),
 name text NOT NULL,
 registration text NOT NULL,
 imei text UNIQUE NOT NULL CHECK (imei ~ '^[0-9]{15}$'),
 model text NOT NULL,
 traccar_id integer UNIQUE NOT NULL,
 subscription_until timestamptz,
 subscription_mode text CHECK (subscription_mode IN ('test','live')),
 plan text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vehicles_owner_idx ON vehicles(owner_id);
CREATE TABLE IF NOT EXISTS payments (
 reference text PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES accounts(id),
 vehicle_id uuid NOT NULL REFERENCES vehicles(id),
 plan text NOT NULL,
 amount integer NOT NULL CHECK(amount>0),
 currency text NOT NULL DEFAULT 'ZAR',
 mode text NOT NULL CHECK(mode IN ('test','live')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid')),
 paystack_id text UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS payments_account_idx ON payments(account_id);
CREATE TABLE IF NOT EXISTS geofences (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
 traccar_id integer UNIQUE NOT NULL,
 name text NOT NULL,
 lat double precision NOT NULL,
 lon double precision NOT NULL,
 radius integer NOT NULL CHECK(radius BETWEEN 50 AND 50000)
);
CREATE TABLE IF NOT EXISTS audit_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid REFERENCES accounts(id),
 action text NOT NULL,
 target text,
 created_at timestamptz DEFAULT now()
);
