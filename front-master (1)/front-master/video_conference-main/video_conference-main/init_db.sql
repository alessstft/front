-- ============================================
-- ИНИЦИАЛИЗАЦИЯ БАЗЫ ДАННЫХ
-- Video Conference System
-- ============================================

-- Создание расширений PostgreSQL
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- ============================================
-- ТАБЛИЦА ПОЛЬЗОВАТЕЛЕЙ
-- ============================================
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR(50), -- Может быть NULL, используется display_name как значение
    email CITEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    global_role TEXT NOT NULL DEFAULT 'user' CHECK (global_role IN ('user', 'technical_admin')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_email_verified BOOLEAN NOT NULL DEFAULT false,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Если username существует и NOT NULL, делаем его nullable
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'users' 
        AND column_name = 'username' 
        AND is_nullable = 'NO'
    ) THEN
        ALTER TABLE users ALTER COLUMN username DROP NOT NULL;
    END IF;
END $$;

-- Создаем индекс на username если его нет
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_created_at ON users(created_at);
CREATE INDEX idx_users_global_role ON users(global_role);

-- ============================================
-- ТАБЛИЦА СЕССИЙ ПОЛЬЗОВАТЕЛЕЙ (refresh tokens)
-- ============================================
CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    revoked_reason TEXT,
    ip_address INET,
    user_agent TEXT
);

CREATE INDEX idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX idx_user_sessions_expires_at ON user_sessions(expires_at);
CREATE INDEX idx_user_sessions_token_hash ON user_sessions(refresh_token_hash);

-- ============================================
-- ТАБЛИЦА КОМНАТ
-- ============================================
CREATE TABLE IF NOT EXISTS rooms (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    livekit_room_name TEXT UNIQUE NOT NULL,
    host_user_id UUID NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','active','ended','cancelled')),
    scheduled_start_at TIMESTAMPTZ,
    scheduled_end_at TIMESTAMPTZ,
    actual_start_at TIMESTAMPTZ,
    actual_end_at TIMESTAMPTZ,
    max_participants INTEGER NOT NULL DEFAULT 10 CHECK (max_participants > 0 AND max_participants <= 500),
    waiting_room_enabled BOOLEAN NOT NULL DEFAULT true,
    is_locked BOOLEAN NOT NULL DEFAULT false,
    password_hash TEXT,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_rooms_host ON rooms(host_user_id);
CREATE INDEX idx_rooms_status ON rooms(status);
CREATE INDEX idx_rooms_scheduled_start ON rooms(scheduled_start_at);
CREATE INDEX idx_rooms_livekit_name ON rooms(livekit_room_name);

-- ============================================
-- ТАБЛИЦА ПРИГЛАШЕНИЙ В КОМНАТЫ
-- ============================================
CREATE TABLE IF NOT EXISTS room_invites (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    created_by_user_id UUID NOT NULL REFERENCES users(id),
    link_token TEXT NOT NULL UNIQUE,
    label TEXT,
    expires_at TIMESTAMPTZ,
    max_uses INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_room_invites_room_id ON room_invites(room_id);
CREATE INDEX idx_room_invites_token ON room_invites(link_token);
CREATE INDEX idx_room_invites_expires ON room_invites(expires_at);

-- ============================================
-- ТАБЛИЦА УЧАСТНИКОВ КОМНАТ
-- ============================================
CREATE TABLE IF NOT EXISTS room_participants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('host','co_host','participant')),
    display_name TEXT NOT NULL,
    livekit_sid TEXT UNIQUE,
    joined_at TIMESTAMPTZ NOT NULL,
    left_at TIMESTAMPTZ,
    leave_reason TEXT,
    is_kicked BOOLEAN NOT NULL DEFAULT false,
    initial_muted BOOLEAN NOT NULL DEFAULT false,
    client_ip INET,
    user_agent TEXT
);

CREATE INDEX idx_rp_room_id_joined_at ON room_participants(room_id, joined_at);
CREATE INDEX idx_rp_user_id ON room_participants(user_id);
CREATE INDEX idx_rp_livekit_sid ON room_participants(livekit_sid);
CREATE INDEX idx_rp_left_at ON room_participants(left_at) WHERE left_at IS NULL;

-- ============================================
-- ТАБЛИЦА WAITING ROOM (комната ожидания)
-- ============================================
CREATE TABLE IF NOT EXISTS waiting_room_entries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id),
    display_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ,
    decided_by_user_id UUID REFERENCES users(id),
    reason TEXT
);

CREATE INDEX idx_wre_room_status ON waiting_room_entries(room_id, status);
CREATE INDEX idx_wre_user ON waiting_room_entries(user_id);
CREATE INDEX idx_wre_requested_at ON waiting_room_entries(requested_at);

-- ============================================
-- ТАБЛИЦА СООБЩЕНИЙ ЧАТА
-- ============================================
CREATE TABLE IF NOT EXISTS chat_messages (
    id BIGSERIAL PRIMARY KEY,
    room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    sender_participant_id UUID REFERENCES room_participants(id),
    message_type TEXT NOT NULL DEFAULT 'user' CHECK (message_type IN ('user','system')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    deleted_by_participant_id UUID REFERENCES room_participants(id)
);

CREATE INDEX idx_chat_room_created_at ON chat_messages(room_id, created_at DESC);
CREATE INDEX idx_chat_sender ON chat_messages(sender_participant_id, created_at DESC);
CREATE INDEX idx_chat_deleted ON chat_messages(deleted_at) WHERE deleted_at IS NULL;

-- ============================================
-- ТАБЛИЦА СТАТИСТИКИ УЧАСТНИКОВ
-- ============================================
CREATE TABLE IF NOT EXISTS participant_stats (
    id BIGSERIAL PRIMARY KEY,
    room_participant_id UUID NOT NULL UNIQUE REFERENCES room_participants(id) ON DELETE CASCADE,
    avg_rtt_ms NUMERIC(10,2),
    max_rtt_ms NUMERIC(10,2),
    avg_jitter_ms NUMERIC(10,2),
    packet_loss_up_pct NUMERIC(5,2),
    packet_loss_down_pct NUMERIC(5,2),
    avg_bitrate_kbps NUMERIC(10,2),
    network_score SMALLINT CHECK (network_score >= 0 AND network_score <= 100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ps_network_score ON participant_stats(network_score);
CREATE INDEX idx_ps_created_at ON participant_stats(created_at);

-- ============================================
-- ТАБЛИЦА НАСТРОЕК ПОЛЬЗОВАТЕЛЯ
-- ============================================
CREATE TABLE IF NOT EXISTS user_settings (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    default_camera_device_id TEXT,
    default_microphone_device_id TEXT,
    default_speaker_device_id TEXT,
    preferred_video_quality TEXT NOT NULL DEFAULT 'auto' CHECK (preferred_video_quality IN ('1080p','720p','480p','360p','auto')),
    preferred_theme TEXT NOT NULL DEFAULT 'system' CHECK (preferred_theme IN ('light','dark','system')),
    mute_mic_on_join BOOLEAN NOT NULL DEFAULT false,
    disable_camera_on_join BOOLEAN NOT NULL DEFAULT false,
    language_code VARCHAR(8) DEFAULT 'ru',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================
-- ТАБЛИЦА ВИДЕОПРОФИЛЕЙ ПОЛЬЗОВАТЕЛЯ
-- ============================================
CREATE TABLE IF NOT EXISTS user_video_profiles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    background_type TEXT NOT NULL CHECK (background_type IN ('none','blur','image')),
    background_image_url TEXT,
    noise_suppression_level TEXT NOT NULL DEFAULT 'medium' CHECK (noise_suppression_level IN ('off','low','medium','high')),
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_uvp_user ON user_video_profiles(user_id);
CREATE INDEX idx_uvp_default ON user_video_profiles(user_id, is_default);

-- ============================================
-- ТАБЛИЦА АУДИТ-ЛОГОВ
-- ============================================
CREATE TABLE IF NOT EXISTS audit_log (
    id BIGSERIAL PRIMARY KEY,
    event_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_user_id UUID REFERENCES users(id),
    actor_role TEXT NOT NULL CHECK (actor_role IN ('user','host','technical_admin','system')),
    room_id UUID REFERENCES rooms(id),
    event_type TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX idx_audit_room_time ON audit_log(room_id, event_time DESC);
CREATE INDEX idx_audit_actor_time ON audit_log(actor_user_id, event_time DESC);
CREATE INDEX idx_audit_event_type ON audit_log(event_type, event_time DESC);

-- ============================================
-- ФУНКЦИИ И ТРИГГЕРЫ
-- ============================================

-- Функция для автоматического обновления updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Триггеры для updated_at
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_rooms_updated_at BEFORE UPDATE ON rooms
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_user_settings_updated_at BEFORE UPDATE ON user_settings
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- ТЕСТОВЫЕ ДАННЫЕ
-- ============================================

-- Тестовые пользователи (пароль для всех: password123)
-- Используем display_name как username (обрезаем до 50 символов)
INSERT INTO users (id, username, email, password_hash, display_name, global_role, is_active, is_email_verified)
SELECT * FROM (VALUES
    ('550e8400-e29b-41d4-a716-446655440001'::UUID, 'Илья', 'ilya@example.com', crypt('password123', gen_salt('bf')), 'Илья', 'user', true, true),
    ('550e8400-e29b-41d4-a716-446655440002'::UUID, 'Иван', 'ivan@example.com', crypt('password123', gen_salt('bf')), 'Иван', 'user', true, true),
    ('550e8400-e29b-41d4-a716-446655440003'::UUID, 'Матвей', 'matvey@example.com', crypt('password123', gen_salt('bf')), 'Матвей', 'user', true, true),
    ('550e8400-e29b-41d4-a716-446655440004'::UUID, 'Артем', 'artem@example.com', crypt('password123', gen_salt('bf')), 'Артем', 'user', true, true),
    ('550e8400-e29b-41d4-a716-446655440005'::UUID, 'Алеся', 'alesya@example.com', crypt('password123', gen_salt('bf')), 'Алеся', 'user', true, true),
    ('550e8400-e29b-41d4-a716-446655440006'::UUID, 'Администратор', 'admin@example.com', crypt('admin123', gen_salt('bf')), 'Администратор', 'technical_admin', true, true)
) AS v(id, username, email, password_hash, display_name, global_role, is_active, is_email_verified)
WHERE NOT EXISTS (SELECT 1 FROM users WHERE users.email = v.email);

-- Создание настроек по умолчанию для тестовых пользователей
INSERT INTO user_settings (user_id, preferred_video_quality, preferred_theme, language_code)
SELECT id, 'auto', 'system', 'ru'
FROM users
WHERE NOT EXISTS (SELECT 1 FROM user_settings WHERE user_settings.user_id = users.id);

-- Тестовая комната
INSERT INTO rooms (id, livekit_room_name, host_user_id, title, description, status, max_participants, waiting_room_enabled)
SELECT 
    '660e8400-e29b-41d4-a716-446655440001'::UUID,
    'test-room-001',
    '550e8400-e29b-41d4-a716-446655440001'::UUID,
    'Тестовая комната',
    'Комната для тестирования системы видеоконференций',
    'active',
    10,
    false
WHERE NOT EXISTS (SELECT 1 FROM rooms WHERE rooms.livekit_room_name = 'test-room-001');

-- ============================================
-- КОММЕНТАРИИ К ТАБЛИЦАМ
-- ============================================

COMMENT ON TABLE users IS 'Основная таблица пользователей системы';
COMMENT ON TABLE user_sessions IS 'Сессии пользователей для управления refresh tokens';
COMMENT ON TABLE rooms IS 'Комнаты видеоконференций';
COMMENT ON TABLE room_invites IS 'Приглашения в комнаты по ссылкам';
COMMENT ON TABLE room_participants IS 'Участники комнат с их ролями и статусами';
COMMENT ON TABLE waiting_room_entries IS 'Заявки на вход в комнату через waiting room';
COMMENT ON TABLE chat_messages IS 'Сообщения чата в комнатах';
COMMENT ON TABLE participant_stats IS 'Статистика качества соединения участников';
COMMENT ON TABLE user_settings IS 'Настройки пользователей (устройства, качество видео и т.д.)';
COMMENT ON TABLE user_video_profiles IS 'Видеопрофили пользователей (фоны, фильтры)';
COMMENT ON TABLE audit_log IS 'Аудит-логи всех действий в системе';

