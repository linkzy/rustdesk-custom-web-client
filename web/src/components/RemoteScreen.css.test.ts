import { describe, it, expect } from 'vitest';

const NODE_FS = 'node:fs';
type NodeFs = { readFileSync(path: string, encoding: 'utf8'): string };
type NodeProcess = { cwd(): string };
const { readFileSync } = (await import(/* @vite-ignore */ NODE_FS)) as NodeFs;
const cwd = (globalThis as unknown as { process: NodeProcess }).process.cwd();
const css = readFileSync(`${cwd}/src/components/RemoteScreen.module.css`, 'utf8');

// These rules are the reason mobile touch doesn't scroll/zoom the page instead of
// driving the remote screen. Assert them directly so a refactor can't drop them.
describe('RemoteScreen touch CSS', () => {
  it('disables browser touch handling on the canvas', () => {
    expect(css).toMatch(/\.canvasFit\s*\{[^}]*touch-action:\s*none/s);
    expect(css).toMatch(/\.canvasNative\s*\{[^}]*touch-action:\s*none/s);
  });

  it('contains overscroll on the containers', () => {
    expect(css).toMatch(/\.containerFit\s*\{[^}]*overscroll-behavior:\s*contain/s);
    expect(css).toMatch(/\.containerNative\s*\{[^}]*overscroll-behavior:\s*contain/s);
  });
});
