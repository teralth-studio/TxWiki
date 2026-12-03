CREATE TABLE IF NOT EXISTS profile_follows (follower_id BIGINT NOT NULL,followed_id BIGINT NOT NULL,PRIMARY KEY(follower_id,followed_id));
