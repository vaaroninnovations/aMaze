CREATE TABLE projects (
  user_id    uuid        NOT NULL,
  id         text        NOT NULL,
  data       jsonb       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE trials (
  user_id      uuid        NOT NULL,
  project_id   text        NOT NULL,
  id           text        NOT NULL,
  trial_number integer     NOT NULL,
  -- Settings and results, listed without reading the large per-sample data.
  summary      jsonb       NOT NULL,
  -- Trajectory and speed for every video sample.
  samples      jsonb       NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, project_id) REFERENCES projects (user_id, id),
  UNIQUE (user_id, project_id, trial_number)
);
