-- Schema for a fresh MySQL 8 instance.
-- RECONSTRUCTED from the application's queries (the original DDL was never in the repo),
-- see docs/rebuild/DATA_MODEL.md. Safe to re-run (IF NOT EXISTS everywhere).
-- Per-user game tables (user_games.`<user_id>`) are NOT created here: the backend creates
-- one at signup (create_user_game_table in main.py).

CREATE DATABASE IF NOT EXISTS basketball CHARACTER SET utf8mb4;
CREATE DATABASE IF NOT EXISTS user_games CHARACTER SET utf8mb4;
CREATE DATABASE IF NOT EXISTS tournament_management CHARACTER SET utf8mb4;

-- ---------------------------------------------------------------- basketball
CREATE TABLE IF NOT EXISTS basketball.users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  user_id VARCHAR(20) NOT NULL,
  name VARCHAR(100) NOT NULL,
  games_played INT NOT NULL DEFAULT 0,
  games_won INT NOT NULL DEFAULT 0,
  games_lost INT NOT NULL DEFAULT 0,
  tournaments_played INT NOT NULL DEFAULT 0,
  tournaments_won INT NOT NULL DEFAULT 0,
  teams_played INT NOT NULL DEFAULT 0,
  points_scored INT NOT NULL DEFAULT 0,
  rebounds INT NOT NULL DEFAULT 0,
  assists INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_user_id (user_id)
);

CREATE TABLE IF NOT EXISTS basketball.teams (
  Sl INT AUTO_INCREMENT PRIMARY KEY,
  team_id VARCHAR(20) NOT NULL,
  creator_id VARCHAR(20) NOT NULL,
  team_name VARCHAR(100) NOT NULL,
  player1_id VARCHAR(20) NOT NULL,
  player1 VARCHAR(100) DEFAULT NULL,
  player2_id VARCHAR(20) NOT NULL,
  player2 VARCHAR(100) DEFAULT NULL,
  player3_id VARCHAR(20) NOT NULL,
  player3 VARCHAR(100) DEFAULT NULL,
  player4_id VARCHAR(20) DEFAULT NULL,
  player4 VARCHAR(100) DEFAULT NULL,
  games_played INT NOT NULL DEFAULT 0,
  games_won INT NOT NULL DEFAULT 0,
  games_lost INT NOT NULL DEFAULT 0,
  tournaments_played INT NOT NULL DEFAULT 0,
  tournaments_won INT NOT NULL DEFAULT 0,
  tournaments_lost INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_teams_team_id (team_id),
  KEY idx_teams_creator (creator_id)
);

-- ------------------------------------------------------- tournament_management
CREATE TABLE IF NOT EXISTS tournament_management.tournaments (
  tournament_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  format VARCHAR(30) NOT NULL,
  created_by_user_id VARCHAR(20) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'upcoming',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_tournaments_owner (created_by_user_id)
);

-- Referenced FK is what makes DELETE /teams/{id} answer 409 "part of a tournament".
CREATE TABLE IF NOT EXISTS tournament_management.tournament_teams (
  tournament_id INT NOT NULL,
  team_id VARCHAR(20) NOT NULL,
  PRIMARY KEY (tournament_id, team_id),
  CONSTRAINT fk_tt_tournament FOREIGN KEY (tournament_id)
    REFERENCES tournament_management.tournaments (tournament_id) ON DELETE CASCADE,
  CONSTRAINT fk_tt_team FOREIGN KEY (team_id)
    REFERENCES basketball.teams (team_id)
);

CREATE TABLE IF NOT EXISTS tournament_management.tournament_fixtures (
  fixture_id INT AUTO_INCREMENT PRIMARY KEY,
  tournament_id INT NOT NULL,
  `round` INT NOT NULL DEFAULT 1,
  -- the frontend reads `match_round`, the backend writes `round`: expose both
  match_round INT GENERATED ALWAYS AS (`round`) VIRTUAL,
  team_a_id VARCHAR(20) NOT NULL,
  team_b_id VARCHAR(20) DEFAULT NULL,           -- NULL = bye
  result VARCHAR(30) NOT NULL DEFAULT 'pending', -- pending | in_progress
  scheduled_time DATETIME DEFAULT NULL,
  game_id VARCHAR(50) DEFAULT NULL,
  score_a INT DEFAULT NULL,
  score_b INT DEFAULT NULL,
  KEY idx_fixtures_tournament (tournament_id),
  CONSTRAINT fk_fix_tournament FOREIGN KEY (tournament_id)
    REFERENCES tournament_management.tournaments (tournament_id) ON DELETE CASCADE
);

-- Nothing in the app writes these two; they are read-only endpoints (always empty for now).
CREATE TABLE IF NOT EXISTS tournament_management.tournament_leaderboard (
  tournament_id INT NOT NULL,
  team_id VARCHAR(20) NOT NULL,
  games_played INT NOT NULL DEFAULT 0,
  wins INT NOT NULL DEFAULT 0,
  losses INT NOT NULL DEFAULT 0,
  points INT NOT NULL DEFAULT 0,
  PRIMARY KEY (tournament_id, team_id),
  CONSTRAINT fk_lb_tournament FOREIGN KEY (tournament_id)
    REFERENCES tournament_management.tournaments (tournament_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tournament_management.tournament_stats (
  tournament_id INT NOT NULL,
  team_id VARCHAR(20) NOT NULL,
  points_scored INT NOT NULL DEFAULT 0,
  fouls INT NOT NULL DEFAULT 0,
  assists INT NOT NULL DEFAULT 0,
  rebounds INT NOT NULL DEFAULT 0,
  PRIMARY KEY (tournament_id, team_id),
  CONSTRAINT fk_st_tournament FOREIGN KEY (tournament_id)
    REFERENCES tournament_management.tournaments (tournament_id) ON DELETE CASCADE
);
