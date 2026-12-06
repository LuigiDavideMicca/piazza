-- A year or two of chat for search to be measured on: 200,000 messages in
-- one workspace, in English, Italian, Chinese, Japanese and Korean, and some
-- that mix two of them. Never for a database somebody uses: it writes a
-- workspace called "bench" and does not take it away.
--
--   createdb piazza_bench, start piazza once on it so the migrations run, then
--   psql -d piazza_bench -f scripts/search-bench.sql
--
-- docs/search.md says what was measured with it, and how to measure again.
--
-- Each language has a few dozen words everybody uses, drawn unevenly so that
-- some are in one message of five and some in one of a hundred, and a long
-- tail of made-up ones (three syllables, or two characters taken from a few
-- hundred) that a search for something particular would be looking for.

select setseed(0.42);

insert into users (email, username, display_name, hash)
select 'bench' || n || '@example.test', 'bench' || n, 'Bench ' || n, 'x' from generate_series(1, 20) n;
insert into workspaces (slug, name) values ('bench', 'Bench');
insert into memberships (workspace_id, user_id, role)
select (select id from workspaces where slug = 'bench'), id, case when username = 'bench1' then 'owner' else 'member' end
  from users where username like 'bench%';
insert into channels (workspace_id, slug, name, kind)
select (select id from workspaces where slug = 'bench'), 'room' || n, 'Room ' || n, case when n % 10 = 0 then 'private' else 'public' end
  from generate_series(1, 40) n;
insert into channel_members (channel_id, user_id)
select c.id, u.id from channels c, users u
 where c.slug like 'room%' and c.workspace_id = (select id from workspaces where slug = 'bench')
   and u.username like 'bench%' and (c.kind = 'public' or u.username in ('bench1', 'bench2', 'bench3'));

create temp table vocab (lang text, words text[]);
insert into vocab values
('en', string_to_array('the to and is of in for it that on we this with you can not have be will at from but are our by an or if so do me what all when there one about out up get just them would time new now please team call need think today see know good like meeting tomorrow update check work release review send budget report customer deploy server issue fix test branch merge ticket invoice design draft deadline lunch office remote sprint backlog staging production database migration feature bug patch rollback contract quarterly forecast spreadsheet onboarding holiday', ' ')),
('it', string_to_array('il la di che e a per un in non con sono ma come si le da ho ci questo anche più se una del mi ha lo quando tutto oggi domani grazie bene fatto poi ancora solo già perché riunione cliente fattura bilancio progetto consegna scadenza ufficio pranzo ferie preventivo ordine rilascio aggiornamento controllo problema soluzione squadra contratto bozza relazione trimestre magazzino spedizione pagamento fornitore', ' ')),
('zh', string_to_array('我们 今天 明天 可以 没有 这个 那个 什么 时候 已经 需要 问题 现在 知道 觉得 一下 还是 因为 所以 但是 会议 预算 报告 客户 发布 服务器 数据库 测试 修复 部署 合同 发票 设计 草稿 截止 午饭 办公室 远程 项目 团队 更新 检查 版本 上线 回滚 季度 预测 表格 假期 付款 供应商 仓库 订单 方案 文档 审核 需求 进度 计划 安排', ' ')),
('ja', string_to_array('です ます これ それ あれ ここ から まで ので けど した して ある いる ない する こと もの 今日 明日 会議 予算 報告 顧客 リリース サーバー データベース テスト 修正 デプロイ 契約 請求書 デザイン 下書き 締め切り 昼ご飯 オフィス リモート プロジェクト チーム 更新 確認 バージョン 本番 ロールバック 四半期 予測 休暇 支払い 倉庫 注文 資料 お願いします ありがとう よろしく 了解', ' ')),
('ko', string_to_array('오늘 내일 우리 지금 이것 그것 정말 그리고 하지만 그래서 있습니다 없습니다 합니다 했습니다 회의 예산 보고서 고객 출시 서버 데이터베이스 테스트 수정 배포 계약 청구서 디자인 초안 마감 점심 사무실 원격 프로젝트 팀 업데이트 확인 버전 운영 롤백 분기 예측 휴가 결제 창고 주문 문서 검토 일정 계획 감사합니다 부탁드립니다 알겠습니다', ' '));

-- the syllables and characters the made-up words are put together from
create temp table tail (lang text, parts text[], take int);
insert into tail values
('en', string_to_array('ba ke lo mi nu ra se ti vo zu dar fen gil hom jup kes lin mor nep pol', ' '), 3),
('it', string_to_array('ca de fi go lu ma ne pi ro su tra bel cio dru fal gne mio pre sco zia', ' '), 3),
('zh', string_to_array('的一是不了人我在有他这中大来上国个到说们为子和你地出道也时年得就那要下以生会自着去之过家学对可她里后小么心多天而能好都然没日于起还发成事只作当想看文无开手十用主行方又如前所本见经头面公同三已老从动两长知民样现分将外但身些与高意进把法此实回二理美点月明其种声全工己话儿者向情部正名定女问力机给等几很业最间新什打便位因重被走电四第门相次东政海口使教西再平真听世气信北少关并内加化由却代军产入先山五太水万市眼体别处总才场师书比住员九笑性通目华报立马命张活难神数件安表原车白应路期叫死常提感金何更反合放做系计或司利受光王果亲界及今京务制解各任至清物台象记边共风战干接它许八特觉望直服毛林题建南度统色字请交爱让', null), 2),
('ja', string_to_array('アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン', null), 4),
('ko', string_to_array('가나다라마바사아자차카타파하고노도로모보소오조초코토포호구누두루무부수우주추쿠투푸후기니디리미비시이지치키티피히', null), 3);

create function pg_temp.say(l text, n int) returns text language plpgsql volatile as $$
declare
  w text[]; t text[]; take int; said text := ''; word text; gap text := case when l in ('zh', 'ja') then '' else ' ' end;
begin
  select words into w from vocab where lang = l;
  select parts, tail.take into t, take from tail where lang = l;
  for i in 1..n loop
    if random() < 0.12 then
      word := '';
      for j in 1..take loop
        word := word || t[1 + floor(random() * array_length(t, 1))::int];
      end loop;
    else
      -- uneven: the first words of a list are said far more than its last
      word := w[1 + floor(power(random(), 2.5) * array_length(w, 1))::int];
    end if;
    said := said || case when i > 1 then gap else '' end || word;
  end loop;
  return said;
end $$;

-- two years of it, the ids in the order of the days, as a chat writes them
insert into messages (channel_id, user_id, body, created_at)
select r.channel_id, r.user_id,
       case n % 20
         when 18 then pg_temp.say('en', 3 + floor(random() * 6)::int) || ' ' || pg_temp.say('zh', 2 + floor(random() * 5)::int)
         when 19 then pg_temp.say('ja', 2 + floor(random() * 5)::int) || ' ' || pg_temp.say('en', 3 + floor(random() * 6)::int)
         else pg_temp.say((array['en', 'en', 'en', 'it', 'it', 'zh', 'zh', 'ja', 'ko'])[1 + n % 9], 4 + floor(random() * 14)::int)
       end,
       now() - interval '730 days' * (1 - n / 200000.0)
  from generate_series(1, 200000) n
 cross join lateral (
       select (select id from channels where workspace_id = (select id from workspaces where slug = 'bench')
                  and slug = 'room' || (1 + (n::bigint * 7919) % 40)) as channel_id,
              (select id from users where username = 'bench' || (1 + (n::bigint * 104729) % 20)) as user_id) r
 order by n;

vacuum analyze messages;
