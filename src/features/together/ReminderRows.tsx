import { formatGatheringTime } from '../social/gathering-time';
import { useTogether, useTogetherRouter } from './navigation';
import { ListRow, Notice, Screen } from '../../features/together/ui';
import { back, useRecord } from '../../features/social/ui';
import { DataEmpty } from '../../features/life/ui';
type Reminder = {
  subjectId: string;
  kind: 'memory' | 'capsule';
  title: string;
  dueDay: string;
  readAt: string | null;
};
export function ReminderRows({ screen = false, inboxEmpty = false }: { screen?: boolean; inboxEmpty?: boolean }) {
  const together = useTogether();
  const router = useTogetherRouter();
  const { data, error, load, busy, run, request } = useRecord<{ reminders: Reminder[] }>(
    '/p2/reminders',
    20000,
  );
  const rows = (
    <>
      {together && <ActivityReminders
        showEmpty={(screen || inboxEmpty) && data?.reminders.length === 0 && !error}
        emptyText={screen ? '还没有生活提醒。' : '当前没有邀请、活动更新或提醒。'}
      />}
      {!!error && (
        <Notice action="重试" onAction={() => void load()}>
          {error}
        </Notice>
      )}
      {!together && !data?.reminders.length && !error && (
        <DataEmpty loading={!data}>还没有生活提醒。</DataEmpty>
      )}
      {data?.reminders.map((item) => (
        <ListRow
          key={item.kind + item.subjectId + item.dueDay}
          title={item.kind === 'capsule' ? '可以开启时光胶囊' : '一段共同回忆'}
          detail={item.title + ' · ' + item.dueDay + (item.readAt ? '' : ' · 新')}
          onPress={() =>
            void run(async () => {
              await request('/p2/reminders/' + item.subjectId + '/read', {
                method: 'POST',
                body: { kind: item.kind, dueDay: item.dueDay },
              });
              if (item.kind === 'capsule')
                router.push({
                  pathname: '/life/project/[id]',
                  params: { id: item.subjectId, kind: 'capsule' },
                });
              else router.push({ pathname: '/life/memories', params: { id: item.subjectId } });
            }, false)
          }
        />
      ))}
    </>
  );
  return screen ? (
    <Screen title="生活提醒" back={back} refreshing={busy} onRefresh={() => void load()}>
      {rows}
    </Screen>
  ) : (
    rows
  );
}

function ActivityReminders({ showEmpty, emptyText }: { showEmpty: boolean; emptyText: string }) {
  const router = useTogetherRouter();
  const { data, error } = useRecord<{ reminders: { id: string; title: string; startsAt: string }[] }>(
    '/p1/activity-reminders',
    30000,
  );
  return (
    <>
      {!error && showEmpty && data?.reminders.length === 0 && (
        <DataEmpty loading={false}>{emptyText}</DataEmpty>
      )}
      {!!error && <Notice>{error}</Notice>}
      {data?.reminders.map((item) => (
        <ListRow
          key={item.id}
          title={item.title}
          detail={
            '活动即将开始 · ' +
            formatGatheringTime(item.startsAt)
          }
          onPress={() => router.push({ pathname: '/gathering/[id]', params: { id: item.id } })}
        />
      ))}
    </>
  );
}
