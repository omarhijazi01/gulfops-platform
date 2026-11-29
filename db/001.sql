CREATE TABLE accounts (
 id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL,
 role text NOT NULL CHECK(role IN ('employee','agent','admin')), office text NOT NULL,
 password_digest text NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE TABLE sessions (digest text PRIMARY KEY, account int NOT NULL REFERENCES accounts, expires timestamptz NOT NULL);
CREATE TABLE incidents (
 id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, title text NOT NULL, details text NOT NULL,
 category text NOT NULL, priority text NOT NULL CHECK(priority IN ('P1','P2','P3','P4')),
 requester int NOT NULL REFERENCES accounts, owner int REFERENCES accounts, state text NOT NULL DEFAULT 'New'
 CHECK(state IN ('New','Assigned','Investigating','Escalated','Resolved','Closed')),
 opened timestamptz NOT NULL DEFAULT now(), due timestamptz NOT NULL, responded timestamptz, resolved timestamptz, cause text
);
CREATE INDEX incidents_requester ON incidents(requester,id DESC);
CREATE TABLE history (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, incident int REFERENCES incidents NOT NULL, actor int REFERENCES accounts NOT NULL, action text NOT NULL, note text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE assets(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,tag text UNIQUE NOT NULL,model text NOT NULL,holder int REFERENCES accounts);
CREATE TABLE requests(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, person int REFERENCES accounts NOT NULL, kind text NOT NULL CHECK(kind IN ('Onboard','Offboard')), requested_by int REFERENCES accounts NOT NULL, finished timestamptz, finished_by int REFERENCES accounts);
CREATE UNIQUE INDEX one_pending ON requests(person) WHERE finished IS NULL;
CREATE TABLE solutions(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,title text NOT NULL,body text NOT NULL,author int REFERENCES accounts NOT NULL);
