import { GameSnapshot, LayoutMode } from './types';

export interface HudActions {
  onStart: () => void;
  onRestart: () => void;
  onTogglePause: () => void;
  onToggleBgm: () => void;
  onToggleMotion: () => void;
}

function mustGetEl<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required HUD element #${id}`);
  }
  return el as T;
}

export class HudController {
  private rootEl: HTMLElement;
  private primaryEl: HTMLElement;
  private scoreEl: HTMLElement;
  private bestEl: HTMLElement;
  private streakEl: HTMLElement;
  private linesEl: HTMLElement;
  private placedEl: HTMLElement;
  private comboChipEl: HTMLElement;

  private audioStatusEl: HTMLElement;
  private bgmBtnEl: HTMLButtonElement;
  private pauseBtnEl: HTMLButtonElement;
  private motionBtnEl: HTMLButtonElement;

  private titleOverlayEl: HTMLElement;
  private titleBestEl: HTMLElement;
  private playBtnEl: HTMLButtonElement;

  private pauseOverlayEl: HTMLElement;
  private pauseSubtextEl: HTMLElement;
  private resumeBtnEl: HTMLButtonElement;
  private pauseRestartBtnEl: HTMLButtonElement;

  private gameOverOverlayEl: HTMLElement;
  private finalScoreEl: HTMLElement;
  private finalBestEl: HTMLElement;
  private finalLinesEl: HTMLElement;
  private finalStreakEl: HTMLElement;
  private newBestRibbonEl: HTMLElement;
  private replayBtnEl: HTMLButtonElement;

  private lastScore = -1;

  constructor(actions: HudActions) {
    this.rootEl = mustGetEl('hud-root');
    this.primaryEl = mustGetEl('hud-primary');
    this.scoreEl = mustGetEl('hud-score');
    this.bestEl = mustGetEl('hud-best');
    this.streakEl = mustGetEl('hud-streak');
    this.linesEl = mustGetEl('hud-lines');
    this.placedEl = mustGetEl('hud-placed');
    this.comboChipEl = mustGetEl('hud-combo-chip');

    this.audioStatusEl = mustGetEl('audio-status');
    this.bgmBtnEl = mustGetEl<HTMLButtonElement>('btn-bgm');
    this.pauseBtnEl = mustGetEl<HTMLButtonElement>('btn-pause');
    this.motionBtnEl = mustGetEl<HTMLButtonElement>('btn-motion');

    this.titleOverlayEl = mustGetEl('overlay-title');
    this.titleBestEl = mustGetEl('title-best-value');
    this.playBtnEl = mustGetEl<HTMLButtonElement>('btn-play');

    this.pauseOverlayEl = mustGetEl('overlay-pause');
    this.pauseSubtextEl = mustGetEl('pause-subtext');
    this.resumeBtnEl = mustGetEl<HTMLButtonElement>('btn-resume');
    this.pauseRestartBtnEl = mustGetEl<HTMLButtonElement>('btn-pause-restart');

    this.gameOverOverlayEl = mustGetEl('overlay-gameover');
    this.finalScoreEl = mustGetEl('final-score');
    this.finalBestEl = mustGetEl('final-best');
    this.finalLinesEl = mustGetEl('final-lines');
    this.finalStreakEl = mustGetEl('final-streak');
    this.newBestRibbonEl = mustGetEl('gameover-new-best');
    this.replayBtnEl = mustGetEl<HTMLButtonElement>('btn-replay');

    const blurActive = () => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    };

    this.playBtnEl.addEventListener('click', () => {
      blurActive();
      actions.onStart();
    });
    this.replayBtnEl.addEventListener('click', () => {
      blurActive();
      actions.onRestart();
    });
    this.resumeBtnEl.addEventListener('click', () => {
      blurActive();
      actions.onTogglePause();
    });
    this.pauseRestartBtnEl.addEventListener('click', () => {
      blurActive();
      actions.onRestart();
    });
    this.pauseBtnEl.addEventListener('click', () => {
      blurActive();
      actions.onTogglePause();
    });
    this.bgmBtnEl.addEventListener('click', () => {
      blurActive();
      actions.onToggleBgm();
    });
    this.motionBtnEl.addEventListener('click', () => {
      blurActive();
      actions.onToggleMotion();
    });
  }

  public setLayoutMode(mode: LayoutMode): void {
    if (this.rootEl.dataset.layout !== mode) {
      this.rootEl.dataset.layout = mode;
    }
  }

  public getPrimaryHeaderBottom(): number {
    return this.primaryEl.getBoundingClientRect().bottom;
  }

  public setMotionUiState(reducedMotion: boolean): void {
    this.motionBtnEl.textContent = reducedMotion ? 'CALM FX' : 'FULL FX';
    this.motionBtnEl.classList.toggle('is-active', !reducedMotion);
  }

  public setAudioUiState(ytAudioEnabled: boolean, bgmEnabled: boolean): void {
    if (ytAudioEnabled) {
      this.audioStatusEl.textContent = 'SFX ON';
      this.audioStatusEl.classList.remove('is-muted');
    } else {
      this.audioStatusEl.textContent = 'MUTED';
      this.audioStatusEl.classList.add('is-muted');
    }
    this.audioStatusEl.setAttribute('data-audio-enabled', String(ytAudioEnabled));

    const effectiveBgm = ytAudioEnabled && bgmEnabled;
    this.bgmBtnEl.textContent = effectiveBgm ? 'BGM ON' : 'BGM OFF';
    this.bgmBtnEl.classList.toggle('is-active', effectiveBgm);
    this.bgmBtnEl.disabled = !ytAudioEnabled;
    this.bgmBtnEl.setAttribute('aria-pressed', String(effectiveBgm));
  }

  public render(snapshot: GameSnapshot): void {
    this.setLayoutMode(snapshot.layoutMode);

    if (snapshot.score !== this.lastScore) {
      this.scoreEl.textContent = snapshot.score.toLocaleString();
      if (this.lastScore >= 0 && snapshot.score > this.lastScore) {
        this.scoreEl.classList.remove('is-pop');
        void this.scoreEl.offsetWidth;
        this.scoreEl.classList.add('is-pop');
      }
      this.lastScore = snapshot.score;
    }

    this.bestEl.textContent = snapshot.bestScore.toLocaleString();
    this.titleBestEl.textContent = snapshot.bestScore.toLocaleString();
    this.streakEl.textContent = `x${snapshot.streak}`;
    this.streakEl.classList.toggle('is-hot', snapshot.streak >= 2);
    this.linesEl.textContent = String(snapshot.linesCleared);
    this.placedEl.textContent = String(snapshot.placedCount);
    this.comboChipEl.textContent = snapshot.lastComboLabel;
    this.comboChipEl.classList.toggle('is-hot', snapshot.streak >= 2);

    // Pause button is only active during playing/user-paused and never overrides host pause
    this.pauseBtnEl.disabled =
      snapshot.pausedByHost || snapshot.phase === 'title' || snapshot.phase === 'gameover';

    // Overlays
    this.titleOverlayEl.classList.toggle('is-open', snapshot.phase === 'title');
    this.pauseOverlayEl.classList.toggle('is-open', snapshot.phase === 'paused');
    this.gameOverOverlayEl.classList.toggle('is-open', snapshot.phase === 'gameover');

    // Host pause compliance: HIDE AND DISABLE both Resume and Restart buttons!
    if (snapshot.pausedByHost) {
      this.pauseSubtextEl.textContent = 'Paused by YouTube Playables';
      this.resumeBtnEl.disabled = true;
      this.resumeBtnEl.hidden = true;
      this.pauseRestartBtnEl.disabled = true;
      this.pauseRestartBtnEl.hidden = true;
    } else {
      this.pauseSubtextEl.textContent = 'Your crystal grid is preserved.';
      this.resumeBtnEl.disabled = false;
      this.resumeBtnEl.hidden = false;
      this.pauseRestartBtnEl.disabled = false;
      this.pauseRestartBtnEl.hidden = false;
    }

    if (snapshot.phase === 'gameover') {
      this.finalScoreEl.textContent = snapshot.score.toLocaleString();
      this.finalBestEl.textContent = snapshot.bestScore.toLocaleString();
      this.finalLinesEl.textContent = String(snapshot.linesCleared);
      this.finalStreakEl.textContent = `x${snapshot.maxStreak}`;
      this.newBestRibbonEl.hidden = !(snapshot.isNewBestRun && snapshot.score > 0);
    }
  }
}
