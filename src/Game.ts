import { sdk } from '@smoud/playable-sdk';
import { createPlayable } from './ad';

type PlayableInstance = {
  resize(width: number, height: number): void;
  pause(): void;
  resume(): void;
  volume(value: number): void;
  finish(): void;
};

export class Game {
  private playable: PlayableInstance;
  private hasFinished = false;

  constructor(width: number, height: number) {
    this.playable = createPlayable({
      width,
      height,
      onInstall: () => sdk.install(),
      onFinish: () => {
        if (!this.hasFinished) {
          this.hasFinished = true;
          sdk.finish();
        }
      }
    });

    sdk.on('interaction', (count: number) => {
      console.log(`Interaction count: ${count}`);
    });

    sdk.start();
  }

  public resize(width: number, height: number): void {
    this.playable.resize(width, height);
  }

  public pause(): void {
    this.playable.pause();
  }

  public resume(): void {
    this.playable.resume();
  }

  public volume(value: number): void {
    this.playable.volume(value);
  }

  public finish(): void {
    this.playable.finish();
  }
}
