CREATE TABLE calendars (
 id int PRIMARY KEY DEFAULT 1 CHECK(id=1),
 name text NOT NULL, timezone text NOT NULL,
 weekdays int[] NOT NULL, start_minute int NOT NULL, end_minute int NOT NULL,
 holidays text[] NOT NULL DEFAULT '{}',
 CHECK(start_minute>=0 AND end_minute<=1440 AND end_minute>start_minute)
);
INSERT INTO calendars VALUES(1,'Gulf support hours','Asia/Amman',ARRAY[0,1,2,3,4],540,1020,'{}');
CREATE TABLE sla_policies (
 priority text PRIMARY KEY CHECK(priority IN ('P1','P2','P3','P4')),
 response_minutes int NOT NULL CHECK(response_minutes BETWEEN 1 AND 43200),
 resolution_minutes int NOT NULL CHECK(resolution_minutes BETWEEN 1 AND 43200),
 CHECK(resolution_minutes>=response_minutes)
);
INSERT INTO sla_policies VALUES('P1',15,240),('P2',60,480),('P3',240,1440),('P4',480,2400);
ALTER TABLE incidents DROP CONSTRAINT incidents_state_check;
ALTER TABLE incidents ADD CONSTRAINT incidents_state_check CHECK(state IN ('New','Assigned','Investigating','Escalated','Waiting','Resolved','Closed'));
ALTER TABLE incidents ADD COLUMN response_due timestamptz;
ALTER TABLE incidents ADD COLUMN calendar_snapshot jsonb;
ALTER TABLE incidents ADD COLUMN version int NOT NULL DEFAULT 1;
UPDATE incidents SET response_due=opened+CASE priority WHEN 'P1' THEN interval '15 minutes' WHEN 'P2' THEN interval '1 hour' WHEN 'P3' THEN interval '4 hours' ELSE interval '8 hours' END;
ALTER TABLE incidents ALTER COLUMN response_due SET NOT NULL;
ALTER TABLE accounts ADD COLUMN force_password_change boolean NOT NULL DEFAULT false;
ALTER TABLE assets ADD COLUMN kind text NOT NULL DEFAULT 'Laptop';
ALTER TABLE assets ADD COLUMN serial text UNIQUE;
ALTER TABLE assets ADD COLUMN warranty date;
ALTER TABLE assets ADD COLUMN notes text NOT NULL DEFAULT '';
CREATE TABLE comments(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 incident int NOT NULL REFERENCES incidents,
 author int NOT NULL REFERENCES accounts,
 body varchar(4000) NOT NULL,
 private boolean NOT NULL DEFAULT false,
 created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE attachments(
 id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 incident int NOT NULL REFERENCES incidents, author int NOT NULL REFERENCES accounts,
 filename varchar(150) NOT NULL, mime text NOT NULL,
 content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 1048576),
 created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notifications(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, account int NOT NULL REFERENCES accounts,
 incident int NOT NULL REFERENCES incidents, kind text NOT NULL, message text NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 UNIQUE(account,incident,kind)
);
CREATE TABLE recovery_requests(
 id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, account int NOT NULL REFERENCES accounts,
 created timestamptz NOT NULL DEFAULT now(), completed timestamptz, issued_by int REFERENCES accounts
);
CREATE UNIQUE INDEX one_recovery ON recovery_requests(account) WHERE completed IS NULL;
CREATE TABLE recovery_tokens(
 digest text PRIMARY KEY, request int NOT NULL REFERENCES recovery_requests,
 expires timestamptz NOT NULL, used timestamptz
);
CREATE TABLE auth_limits(key text PRIMARY KEY, attempts int NOT NULL, expires timestamptz NOT NULL);
CREATE TABLE audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor int REFERENCES accounts,
 request_id text, entity text NOT NULL, record_id text NOT NULL, action text NOT NULL,
 before jsonb, after jsonb, at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION audit_entity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_data jsonb; new_data jsonb;
BEGIN
 IF current_setting('app.restore',true)='yes' THEN RETURN coalesce(NEW,OLD); END IF;
 IF TG_OP<>'INSERT' THEN old_data=to_jsonb(OLD)-'password_digest'-'content'; END IF;
 IF TG_OP<>'DELETE' THEN new_data=to_jsonb(NEW)-'password_digest'-'content'; END IF;
 IF TG_TABLE_NAME='accounts' AND old_data IS NOT NULL AND new_data=old_data THEN
   RETURN NEW;
 END IF;
 INSERT INTO audit(actor,request_id,entity,record_id,action,before,after)
 VALUES(nullif(current_setting('app.actor',true),'')::int,
 nullif(current_setting('app.request_id',true),''),TG_TABLE_NAME,
 coalesce(new_data->>'id',old_data->>'id',new_data->>'priority',old_data->>'priority'),TG_OP,old_data,new_data);
 RETURN coalesce(NEW,OLD);
END;
$$;
CREATE TRIGGER audit_accounts AFTER INSERT OR UPDATE OR DELETE ON accounts FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE TRIGGER audit_incidents AFTER INSERT OR UPDATE OR DELETE ON incidents FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE TRIGGER audit_assets AFTER INSERT OR UPDATE OR DELETE ON assets FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE TRIGGER audit_requests AFTER INSERT OR UPDATE OR DELETE ON requests FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE TRIGGER audit_solutions AFTER INSERT OR UPDATE OR DELETE ON solutions FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE TRIGGER audit_comments AFTER INSERT OR UPDATE OR DELETE ON comments FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE TRIGGER audit_attachments AFTER INSERT OR UPDATE OR DELETE ON attachments FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE TRIGGER audit_calendars AFTER INSERT OR UPDATE OR DELETE ON calendars FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE TRIGGER audit_policies AFTER INSERT OR UPDATE OR DELETE ON sla_policies FOR EACH ROW EXECUTE FUNCTION audit_entity();
CREATE FUNCTION protect_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit events are append only'; END;
$$;
CREATE TRIGGER protect_audit BEFORE UPDATE OR DELETE ON audit FOR EACH ROW EXECUTE FUNCTION protect_audit();
CREATE INDEX history_incident ON history(incident,id DESC);
CREATE INDEX comments_incident ON comments(incident,id);
CREATE INDEX attachments_incident ON attachments(incident);
CREATE INDEX audit_time ON audit(at DESC);
CREATE INDEX sessions_expiry ON sessions(expires);
CREATE INDEX incidents_due ON incidents(due) WHERE resolved IS NULL;
