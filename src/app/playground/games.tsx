import { useTogetherRouter } from '../../features/together/navigation';
import { useState } from 'react';

import { Screen } from '../../features/together/ui';
import { Chips, GameCard } from '../../features/play/Cards';
import { InviteButton } from '../../features/play/Gather';
import { gameModes, games } from '../../features/play/games';

export default function GamesScreen() {
  const router = useTogetherRouter();
  const [mode, setMode] = useState<typeof gameModes[number]>('全部');
  const playable = games.filter((game) => mode === '全部' || game.mode === mode);
  return <Screen title="小游戏" back={() => router.canGoBack() ? router.back() : router.replace('/life')}>
      <Chips items={gameModes} value={mode} onChange={setMode} />
      {playable.map((game, index) => <GameCard key={game.id} game={game} featured={index === 0} />)}
      <InviteButton message="下次见面来玩一局？我们可以在同一部手机上轮流出招。" />
  </Screen>;
}
