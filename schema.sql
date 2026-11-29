-- MarnusGrade: схема базы. Выполнить целиком в Supabase -> SQL Editor.
-- Скрипт идемпотентный: можно запускать поверх старой версии, данные сохраняются.

-- ============ ТАБЛИЦЫ ============

create table if not exists users (
  user_id    bigint primary key,
  username   text,
  balance    bigint not null default 0 check (balance >= 0),
  banned     boolean not null default false,
  last_play  timestamptz,
  created_at timestamptz not null default now()
);
alter table users alter column balance set default 0;            -- демо-баланс 1000 убран
alter table users add column if not exists bonus_locked    bigint not null default 0;  -- часть баланса, заблокированная вейджером
alter table users add column if not exists wager_left      bigint not null default 0;  -- сколько ещё нужно отыграть
alter table users add column if not exists wager_total     bigint not null default 0;  -- сколько нужно было отыграть всего
alter table users add column if not exists total_deposited bigint not null default 0;
alter table users add column if not exists referred_by     bigint;
alter table users add column if not exists server_seed     text;                       -- секрет, раскрывается при смене
alter table users add column if not exists client_seed     text;
alter table users add column if not exists nonce           bigint not null default 0;
alter table users add column if not exists deposit_limit   bigint;                     -- месячный лимит пополнений
alter table users add column if not exists excluded_until  timestamptz;                -- перерыв / самоисключение
create index if not exists users_ref_idx on users (referred_by);

-- старая таблица истории апгрейдов (оставлена для старых данных)
create table if not exists upgrades (
  id         bigserial primary key,
  user_id    bigint not null references users(user_id),
  bet        bigint not null,
  multiplier numeric not null,
  chance     numeric not null,
  win        boolean not null,
  payout     bigint not null,
  created_at timestamptz not null default now()
);
create index if not exists upgrades_user_idx on upgrades (user_id, id desc);

-- раунды всех игр. state содержит секретные данные (позиции мин, точку краша) — наружу не отдаётся
create table if not exists rounds (
  id          bigserial primary key,
  user_id     bigint not null references users(user_id),
  game        text not null,                       -- upgrade | crash | mines | roulette | slots
  bet         bigint not null,
  status      text not null default 'active',      -- active | won | lost
  multiplier  numeric not null default 0,
  payout      bigint not null default 0,
  state       jsonb not null default '{}',
  seed_hash   text,
  client_seed text,
  nonce       bigint,
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists rounds_user_idx on rounds (user_id, id desc);
create index if not exists rounds_game_idx on rounds (game, id desc);
create unique index if not exists rounds_one_active on rounds (user_id, game) where status = 'active';

-- журнал всех движений денег
create table if not exists transactions (
  id            bigserial primary key,
  user_id       bigint not null references users(user_id),
  type          text not null,    -- deposit | bonus | referral | promo | bet | win | withdraw | withdraw_refund | admin
  amount        bigint not null,  -- со знаком
  balance_after bigint not null,
  meta          jsonb not null default '{}',
  created_at    timestamptz not null default now()
);
create index if not exists tx_user_idx on transactions (user_id, id desc);

create table if not exists deposits (
  id         bigserial primary key,
  user_id    bigint not null references users(user_id),
  amount     bigint not null check (amount > 0),
  method     text not null,                        -- cryptobot | manual
  status     text not null default 'pending',      -- pending | paid | rejected | expired
  invoice_id text,
  pay_url    text,
  use_bonus  boolean not null default false,
  created_at timestamptz not null default now(),
  paid_at    timestamptz
);
create index if not exists deposits_user_idx on deposits (user_id, id desc);
create unique index if not exists deposits_invoice_uq on deposits (invoice_id) where invoice_id is not null;

create table if not exists withdrawals (
  id           bigserial primary key,
  user_id      bigint not null references users(user_id),
  amount       bigint not null check (amount > 0),
  method       text not null,
  details      text not null,
  status       text not null default 'pending',    -- pending | paid | rejected
  admin_id     bigint,
  note         text,
  created_at   timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists wd_status_idx on withdrawals (status, id);
create index if not exists wd_user_idx on withdrawals (user_id, id desc);

create table if not exists promo_codes (
  code       text primary key,
  amount     bigint not null check (amount > 0),
  max_uses   int not null default 1,
  used       int not null default 0,
  active     boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists promo_uses (
  code    text not null references promo_codes(code) on delete cascade,
  user_id bigint not null references users(user_id),
  used_at timestamptz not null default now(),
  primary key (code, user_id)
);

-- раскрытые серверные сиды (после смены сида игрок может пересчитать свои раунды)
create table if not exists seed_reveals (
  user_id     bigint not null references users(user_id),
  seed_hash   text not null,
  server_seed text not null,
  revealed_at timestamptz not null default now(),
  primary key (user_id, seed_hash)
);
alter table seed_reveals enable row level security;

-- ожидание ввода суммы в админке
create table if not exists admin_pending (
  admin_id   bigint primary key,
  target     bigint not null,
  page       int not null default 0,
  created_at timestamptz not null default now()
);

-- RLS включён, политик нет: с публичным ключом данные недоступны, сервер ходит через service_role
alter table users enable row level security;
alter table upgrades enable row level security;
alter table rounds enable row level security;
alter table transactions enable row level security;
alter table deposits enable row level security;
alter table withdrawals enable row level security;
alter table promo_codes enable row level security;
alter table promo_uses enable row level security;
alter table admin_pending enable row level security;

-- ============ ФУНКЦИИ (всё, что двигает деньги, — атомарно) ============

-- запись в журнал с актуальным балансом (внутренняя)
create or replace function _tx(p_user bigint, p_type text, p_amount bigint, p_meta jsonb default '{}')
returns void language plpgsql as $$
begin
  insert into transactions (user_id, type, amount, balance_after, meta)
  values (p_user, p_type, p_amount, (select balance from users where user_id = p_user), p_meta);
end $$;

-- старт раунда. p_instant = true: игра завершается сразу (апгрейд, рулетка, слоты)
create or replace function game_start(
  p_user bigint, p_game text, p_bet bigint, p_nonce bigint, p_seed_hash text, p_client_seed text,
  p_state jsonb, p_wager bigint, p_instant boolean, p_mult numeric, p_payout bigint, p_won boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u users%rowtype; v_id bigint; v_bal bigint;
begin
  select * into u from users where user_id = p_user for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'nouser'); end if;
  if u.banned then return jsonb_build_object('ok', false, 'error', 'banned'); end if;
  if u.excluded_until is not null and u.excluded_until > now() then
    return jsonb_build_object('ok', false, 'error', 'excluded', 'until', u.excluded_until);
  end if;
  if u.server_seed is null or encode(sha256(convert_to(u.server_seed, 'UTF8')), 'hex') <> p_seed_hash
     or u.nonce <> p_nonce - 1 then
    return jsonb_build_object('ok', false, 'error', 'retry');
  end if;
  if u.last_play is not null and u.last_play > now() - interval '1 second' then
    return jsonb_build_object('ok', false, 'error', 'cooldown');
  end if;
  if u.balance < p_bet then return jsonb_build_object('ok', false, 'error', 'funds'); end if;
  if not p_instant and exists (select 1 from rounds where user_id = p_user and game = p_game and status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'active');
  end if;

  update users set
    balance = balance - p_bet + case when p_instant then p_payout else 0 end,
    nonce = p_nonce, last_play = now(),
    wager_left = greatest(wager_left - p_wager, 0)
  where user_id = p_user;
  update users set bonus_locked = case when wager_left = 0 then 0 else least(bonus_locked, balance) end
  where user_id = p_user returning balance into v_bal;

  insert into rounds (user_id, game, bet, status, multiplier, payout, state, seed_hash, client_seed, nonce, finished_at)
  values (p_user, p_game, p_bet,
          case when not p_instant then 'active' when p_won then 'won' else 'lost' end,
          case when p_instant then p_mult else 0 end,
          case when p_instant then p_payout else 0 end,
          p_state, p_seed_hash, p_client_seed, p_nonce,
          case when p_instant then now() else null end)
  returning id into v_id;

  -- в журнал: ставка с балансом после списания, выигрыш отдельной записью
  insert into transactions (user_id, type, amount, balance_after, meta)
  values (p_user, 'bet', -p_bet, v_bal - case when p_instant then p_payout else 0 end,
          jsonb_build_object('game', p_game, 'round', v_id));
  if p_instant and p_payout > 0 then
    insert into transactions (user_id, type, amount, balance_after, meta)
    values (p_user, 'win', p_payout, v_bal, jsonb_build_object('game', p_game, 'round', v_id));
  end if;
  return jsonb_build_object('ok', true, 'round', v_id, 'balance', v_bal);
end $$;

-- завершение активного раунда (mines / crash). Повторный вызов безопасен: вернёт finished
create or replace function game_finish(p_round bigint, p_user bigint, p_won boolean, p_mult numeric, p_payout bigint, p_state jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r rounds%rowtype; v_bal bigint;
begin
  perform 1 from users where user_id = p_user for update;
  update rounds set status = case when p_won then 'won' else 'lost' end,
         multiplier = p_mult, payout = p_payout, state = p_state, finished_at = now()
   where id = p_round and user_id = p_user and status = 'active'
   returning * into r;
  if not found then return jsonb_build_object('ok', false, 'error', 'finished'); end if;
  update users set balance = balance + p_payout where user_id = p_user returning balance into v_bal;
  if p_payout > 0 then
    perform _tx(p_user, 'win', p_payout, jsonb_build_object('game', r.game, 'round', r.id));
  end if;
  return jsonb_build_object('ok', true, 'balance', v_bal);
end $$;

-- сохранение промежуточного состояния активного раунда (открытые клетки)
create or replace function round_update(p_round bigint, p_user bigint, p_state jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update rounds set state = p_state where id = p_round and user_id = p_user and status = 'active';
  return found;
end $$;

-- зачисление депозита. Идемпотентно: сработает один раз
create or replace function deposit_credit(
  p_id bigint, p_bonus_pct int, p_bonus_max bigint, p_wager_mult int, p_first_only boolean,
  p_ref_pct int, p_ref_max bigint, p_ref_wager int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d deposits%rowtype; u users%rowtype; v_bonus bigint := 0; v_ref bigint := 0; v_w bigint; v_bal bigint;
begin
  update deposits set status = 'paid', paid_at = now() where id = p_id and status = 'pending' returning * into d;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_pending'); end if;
  select * into u from users where user_id = d.user_id for update;

  if d.use_bonus and u.wager_left = 0 and (not p_first_only or u.total_deposited = 0) then
    v_bonus := least(floor(d.amount * p_bonus_pct / 100.0)::bigint, p_bonus_max);
  end if;
  v_w := v_bonus * p_wager_mult;

  update users set
    balance = balance + d.amount + v_bonus,
    total_deposited = total_deposited + d.amount,
    bonus_locked = bonus_locked + v_bonus,
    wager_total = case when wager_left = 0 then v_w else wager_total + v_w end,
    wager_left = wager_left + v_w
  where user_id = d.user_id returning balance into v_bal;
  insert into transactions (user_id, type, amount, balance_after, meta)
  values (d.user_id, 'deposit', d.amount, v_bal - v_bonus, jsonb_build_object('deposit', d.id, 'method', d.method));
  if v_bonus > 0 then
    insert into transactions (user_id, type, amount, balance_after, meta)
    values (d.user_id, 'bonus', v_bonus, v_bal, jsonb_build_object('deposit', d.id));
  end if;

  -- реферальная награда за первый депозит приглашённого
  if u.total_deposited = 0 and u.referred_by is not null and p_ref_pct > 0 then
    v_ref := least(floor(d.amount * p_ref_pct / 100.0)::bigint, p_ref_max);
    if v_ref > 0 and exists (select 1 from users where user_id = u.referred_by) then
      update users set balance = balance + v_ref, bonus_locked = bonus_locked + v_ref,
             wager_total = case when wager_left = 0 then v_ref * p_ref_wager else wager_total + v_ref * p_ref_wager end,
             wager_left = wager_left + v_ref * p_ref_wager
       where user_id = u.referred_by;
      perform _tx(u.referred_by, 'referral', v_ref, jsonb_build_object('friend', d.user_id, 'deposit', d.id));
    else
      v_ref := 0;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'user_id', d.user_id, 'amount', d.amount, 'bonus', v_bonus,
                            'balance', v_bal, 'ref_user', u.referred_by, 'ref_reward', v_ref);
end $$;

-- заявка на вывод: деньги сразу списываются с баланса и ждут решения админа
create or replace function withdraw_request(p_user bigint, p_amount bigint, p_method text, p_details text, p_require_deposit boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u users%rowtype; v_id bigint; v_bal bigint;
begin
  select * into u from users where user_id = p_user for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'nouser'); end if;
  if u.banned then return jsonb_build_object('ok', false, 'error', 'banned'); end if;
  if p_require_deposit and u.total_deposited = 0 then return jsonb_build_object('ok', false, 'error', 'need_deposit'); end if;
  if p_amount > greatest(u.balance - u.bonus_locked, 0) then return jsonb_build_object('ok', false, 'error', 'funds'); end if;
  if (select count(*) from withdrawals where user_id = p_user and status = 'pending') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  update users set balance = balance - p_amount where user_id = p_user returning balance into v_bal;
  insert into withdrawals (user_id, amount, method, details) values (p_user, p_amount, p_method, p_details) returning id into v_id;
  perform _tx(p_user, 'withdraw', -p_amount, jsonb_build_object('withdrawal', v_id, 'method', p_method));
  update users set bonus_locked = case when wager_left = 0 then 0 else least(bonus_locked, balance) end where user_id = p_user;
  return jsonb_build_object('ok', true, 'id', v_id, 'balance', v_bal);
end $$;

-- решение админа по выводу: выплачено / отклонено (с возвратом денег)
create or replace function withdraw_resolve(p_id bigint, p_admin bigint, p_paid boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w withdrawals%rowtype; v_bal bigint;
begin
  update withdrawals set status = case when p_paid then 'paid' else 'rejected' end,
         admin_id = p_admin, note = p_note, processed_at = now()
   where id = p_id and status = 'pending' returning * into w;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_pending'); end if;
  if not p_paid then
    update users set balance = balance + w.amount where user_id = w.user_id returning balance into v_bal;
    perform _tx(w.user_id, 'withdraw_refund', w.amount, jsonb_build_object('withdrawal', w.id));
  end if;
  return jsonb_build_object('ok', true, 'user_id', w.user_id, 'amount', w.amount, 'paid', p_paid);
end $$;

-- промокод: начисляется как бонус с вейджером
create or replace function promo_redeem(p_user bigint, p_code text, p_wager_mult int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c promo_codes%rowtype; u users%rowtype; v_bal bigint;
begin
  select * into u from users where user_id = p_user for update;
  if not found or u.banned then return jsonb_build_object('ok', false, 'error', 'banned'); end if;
  select * into c from promo_codes where code = upper(trim(p_code)) for update;
  if not found or not c.active or (c.expires_at is not null and c.expires_at < now()) then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if c.used >= c.max_uses then return jsonb_build_object('ok', false, 'error', 'exhausted'); end if;
  if exists (select 1 from promo_uses where code = c.code and user_id = p_user) then
    return jsonb_build_object('ok', false, 'error', 'already');
  end if;
  insert into promo_uses (code, user_id) values (c.code, p_user);
  update promo_codes set used = used + 1 where code = c.code;
  update users set balance = balance + c.amount, bonus_locked = bonus_locked + c.amount,
         wager_total = case when wager_left = 0 then c.amount * p_wager_mult else wager_total + c.amount * p_wager_mult end,
         wager_left = wager_left + c.amount * p_wager_mult
   where user_id = p_user returning balance into v_bal;
  perform _tx(p_user, 'promo', c.amount, jsonb_build_object('code', c.code));
  return jsonb_build_object('ok', true, 'amount', c.amount, 'balance', v_bal);
end $$;

-- ручная корректировка баланса админом (+/-), попадает в журнал
create or replace function change_balance(p_user bigint, p_amount bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare v bigint; v_old bigint;
begin
  select balance into v_old from users where user_id = p_user for update;
  if not found then return null; end if;
  update users set balance = greatest(balance + p_amount, 0) where user_id = p_user returning balance into v;
  perform _tx(p_user, 'admin', v - v_old, '{}');
  update users set bonus_locked = case when wager_left = 0 then 0 else least(bonus_locked, balance) end where user_id = p_user;
  return v;
end $$;

-- ============ СТАТИСТИКА ============

create or replace function user_stats(p_user bigint)
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'games', (select count(*) from rounds where user_id = p_user and status <> 'active')
           + (select count(*) from upgrades where user_id = p_user),
    'wins',  (select count(*) from rounds where user_id = p_user and status = 'won')
           + (select count(*) from upgrades where user_id = p_user and win),
    'bets',  (select coalesce(sum(bet), 0) from rounds where user_id = p_user and status <> 'active')
           + (select coalesce(sum(bet), 0) from upgrades where user_id = p_user),
    'payouts', (select coalesce(sum(payout), 0) from rounds where user_id = p_user)
             + (select coalesce(sum(payout), 0) from upgrades where user_id = p_user),
    'deposited', (select coalesce(sum(amount), 0) from deposits where user_id = p_user and status = 'paid'),
    'withdrawn', (select coalesce(sum(amount), 0) from withdrawals where user_id = p_user and status = 'paid')) $$;

create or replace function admin_stats()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'users', (select count(*) from users),
    'banned', (select count(*) from users where banned),
    'total', (select coalesce(sum(balance), 0) from users),
    'games', (select count(*) from rounds where status <> 'active') + (select count(*) from upgrades),
    'bets', (select coalesce(sum(bet), 0) from rounds where status <> 'active') + (select coalesce(sum(bet), 0) from upgrades),
    'payouts', (select coalesce(sum(payout), 0) from rounds) + (select coalesce(sum(payout), 0) from upgrades),
    'deposits', (select coalesce(sum(amount), 0) from deposits where status = 'paid'),
    'withdrawn', (select coalesce(sum(amount), 0) from withdrawals where status = 'paid'),
    'wd_pending', (select count(*) from withdrawals where status = 'pending'),
    'wd_pending_sum', (select coalesce(sum(amount), 0) from withdrawals where status = 'pending'),
    'dp_pending', (select count(*) from deposits where status = 'pending' and method = 'manual')) $$;

-- ============ ПРАВА ============

revoke all on function
  _tx(bigint, text, bigint, jsonb),
  game_start(bigint, text, bigint, bigint, text, text, jsonb, bigint, boolean, numeric, bigint, boolean),
  game_finish(bigint, bigint, boolean, numeric, bigint, jsonb),
  round_update(bigint, bigint, jsonb),
  deposit_credit(bigint, int, bigint, int, boolean, int, bigint, int),
  withdraw_request(bigint, bigint, text, text, boolean),
  withdraw_resolve(bigint, bigint, boolean, text),
  promo_redeem(bigint, text, int),
  change_balance(bigint, bigint), user_stats(bigint), admin_stats()
from public, anon, authenticated;

grant execute on function
  game_start(bigint, text, bigint, bigint, text, text, jsonb, bigint, boolean, numeric, bigint, boolean),
  game_finish(bigint, bigint, boolean, numeric, bigint, jsonb),
  round_update(bigint, bigint, jsonb),
  deposit_credit(bigint, int, bigint, int, boolean, int, bigint, int),
  withdraw_request(bigint, bigint, text, text, boolean),
  withdraw_resolve(bigint, bigint, boolean, text),
  promo_redeem(bigint, text, int),
  change_balance(bigint, bigint), user_stats(bigint), admin_stats()
to service_role;

-- старая функция больше не используется
drop function if exists play_upgrade(bigint, bigint, numeric, numeric, boolean);
