import './styles.css';
import { PrismGridEngine } from './game/engine';
import { HudController } from './game/hudController';
import { soundEngine } from './game/soundEngine';
import { parseSavePayload, SavePayload, ytSdk } from './sdk/ytgame';

/**
 * Bootstrapper for Prism Grid.
 * Enforces official YouTube Playables startup & certification lifecycle:
 * 1. Sync ytSdk.isAudioEnabled() & subscribe to onAudioEnabledChange / onPause / onResume (NO visibilitychange!)
 * 2. Render first real frame on Canvas -> ytSdk.firstFrameReady()
 * 3. await ytSdk.loadData() BEFORE any ytSdk.saveData()
 * 4. Call ytSdk.gameReady() once loaded and fully interactive
 */
function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #game-canvas element');
  }

  let persisted: SavePayload = {
    bestScore: 0,
    bestStreak: 0,
    totalLinesCleared: 0,
    gamesPlayed: 0,
  };
  let lastSentScore = 0;
  let dataLoaded = false;
  let engineRef: PrismGridEngine | null = null;

  const persistProgress = (forceFlush = false): void => {
    if (!dataLoaded) return;
    const serialized = JSON.stringify(persisted);
    if (forceFlush || serialized.length <= 65536) {
      void ytSdk.saveData(serialized);
    }
  };

  const hud = new HudController({
    onStart: () => {
      engineRef?.startGame();
    },
    onRestart: () => {
      engineRef?.restartGame();
    },
    onTogglePause: () => {
      engineRef?.toggleUserPause();
    },
    onToggleBgm: () => {
      if (!soundEngine.isYtAudioEnabled) return;
      soundEngine.unlock();
      const next = soundEngine.toggleBgm();
      soundEngine.playUiClick();
      hud.setAudioUiState(soundEngine.isYtAudioEnabled, next);
    },
    onToggleMotion: () => {
      if (!engineRef) return;
      soundEngine.unlock();
      const reduced = engineRef.toggleReducedMotion();
      soundEngine.playUiClick();
      hud.setMotionUiState(reduced);
    },
  });

  // Sync audio strictly from YouTube Playables SDK (never override YT mute)
  const initialAudioEnabled = ytSdk.isAudioEnabled();
  soundEngine.setYtAudioEnabled(initialAudioEnabled);
  hud.setAudioUiState(initialAudioEnabled, soundEngine.isBgmEnabled);

  ytSdk.onAudioEnabledChange((enabled: boolean) => {
    soundEngine.setYtAudioEnabled(enabled);
    hud.setAudioUiState(enabled, soundEngine.isBgmEnabled);
  });

  // Rely strictly on ytgame.system.onPause / onResume (NEVER visibilitychange)
  ytSdk.onPause(() => {
    soundEngine.setHostPaused(true);
    engineRef?.setHostPaused(true);
    persistProgress(true);
  });

  ytSdk.onResume(() => {
    soundEngine.setHostPaused(false);
    engineRef?.setHostPaused(false);
  });

  const engine = new PrismGridEngine(canvas, {
    measurePortraitHeaderBottom: () => hud.getPrimaryHeaderBottom(),
    onLayoutModeChange: (mode) => hud.setLayoutMode(mode),
    onFirstFrameRendered: () => {
      // Strictly call firstFrameReady() BEFORE loadData() & gameReady()
      ytSdk.firstFrameReady();

      void (async () => {
        const raw = await ytSdk.loadData();
        persisted = parseSavePayload(raw);
        dataLoaded = true;
        lastSentScore = persisted.bestScore;
        engine.setInitialProgress(persisted.bestScore);

        // Fully loaded & interactable -> signal gameReady()
        ytSdk.gameReady();
      })();
    },
    onStateChange: (snapshot) => {
      hud.render(snapshot);
    },
    onScoreProgress: (score, bestScore, maxStreak, linesCleared, isNewBest) => {
      let dirty = false;
      if (bestScore > persisted.bestScore) {
        persisted.bestScore = bestScore;
        dirty = true;
      }
      if (maxStreak > persisted.bestStreak) {
        persisted.bestStreak = maxStreak;
        dirty = true;
      }
      if (dirty) {
        persistProgress();
      }

      // Send integer score matching cloud-saved best score
      if (isNewBest && bestScore > lastSentScore) {
        lastSentScore = bestScore;
        void ytSdk.sendScore(bestScore);
      } else if (score > 0 && lastSentScore === 0) {
        lastSentScore = score;
        void ytSdk.sendScore(score);
      }
      void linesCleared;
    },
    onGameOver: (score, bestScore, maxStreak, linesCleared) => {
      persisted.gamesPlayed += 1;
      persisted.totalLinesCleared += linesCleared;
      if (bestScore > persisted.bestScore) {
        persisted.bestScore = bestScore;
      }
      if (maxStreak > persisted.bestStreak) {
        persisted.bestStreak = maxStreak;
      }
      persistProgress(true);

      const finalBest = Math.max(score, bestScore, persisted.bestScore);
      if (finalBest > 0 && finalBest > lastSentScore) {
        lastSentScore = finalBest;
        void ytSdk.sendScore(finalBest);
      }
    },
  });

  engineRef = engine;
  hud.setMotionUiState(engine.reducedMotion);
  engine.startLoop();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
