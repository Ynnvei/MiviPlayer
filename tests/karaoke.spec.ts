import { test, expect } from '@playwright/test'
import { clientFixture } from './client-fixture'
test('fullscreen lyrics has a microphone below the fullscreen tool and one click controls the current song', async ({ page }) => {
  await clientFixture(page)
  expect(await page.evaluate(() => (window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='start'))).toHaveLength(0)
  await page.getByRole('button',{name:'歌曲',exact:true}).click(); await page.locator('.song-entry').first().locator('.song-title-main').dblclick()
  await page.getByRole('button',{name:'全屏歌词',exact:true}).click()
  const mic = page.getByRole('button',{name:'开启 K 歌，实时消除人声',exact:true})
  await expect(mic).toBeVisible(); const rect=await mic.boundingBox(), windowRect=await page.locator('.reference-window-zone').boundingBox()
  expect(rect!.y).toBeGreaterThan(windowRect!.y+65);expect(rect!.x).toBeGreaterThan(1000)
  await mic.click();await expect(page.getByRole('button',{name:'关闭 K 歌，恢复原声',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-busy','false')
  await expect(page.locator('.lyrics-karaoke-button')).not.toHaveAttribute('title')
  await expect(page.locator('.lyrics-karaoke-tooltip,.lyrics-karaoke-status,.karaoke-loading-ring')).toHaveCount(0)
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='start'))).toHaveLength(1)
  await page.screenshot({path:'docs/screenshots/karaoke-fullscreen.png'})
  await page.getByRole('button',{name:'关闭 K 歌，恢复原声',exact:true}).click();await expect(mic).toHaveAttribute('aria-pressed','false')
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.some((c:any)=>c.karaoke==='mode'))).toBe(false)
  await expect.poll(()=>page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='stop').length)).toBe(1)
  await page.keyboard.press('Escape');expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='stop'))).toHaveLength(1)
})
test('accompaniment survives closing lyrics and navigating home, library and search',async({page})=>{
  await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-title-main').first().dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await page.locator('.lyrics-karaoke-button').click();await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-active','true');
  const token=await page.evaluate(()=>(window as any).__miviClient.karaoke.token);await page.keyboard.press('Escape');await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase','closed');
  await page.getByRole('button',{name:'主页',exact:true}).click();await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.getByRole('button',{name:'打开搜索',exact:true}).click();const search=page.getByRole('combobox',{name:'搜索 Apple Music'});await search.fill('伴奏');await search.press('Enter');
  const actual=await page.evaluate(()=>({state:(window as any).__miviClient.karaoke,stops:(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='stop')}));expect(actual.state.token).toBe(token);expect(actual.state.enabled).toBe(true);expect(actual.stops).toHaveLength(0);
  await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await expect(page.locator('.lyrics-karaoke-button')).toHaveAttribute('aria-pressed','true');expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='start'))).toHaveLength(1);
})
test('loading microphone remains cancellable, failure resets it and no new window is opened', async ({page})=>{
  await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-entry').first().locator('.song-title-main').dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click()
  await page.evaluate(()=>{(window as any).__miviClient.karaokeDelay=2000})
  await page.getByRole('button',{name:'开启 K 歌，实时消除人声',exact:true}).click();await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-busy','true')
  await page.getByRole('button',{name:'关闭 K 歌，恢复原声',exact:true}).evaluate(b=>b.click());await expect(page.locator('.lyrics-karaoke-button')).toHaveAttribute('aria-pressed','false')
  await page.evaluate(()=>{(window as any).__miviClient.karaokeDelay=0;(window as any).__miviClient.karaokeError=true})
  await page.locator('.lyrics-karaoke-button').click();await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-error','true');await expect(page.locator('.lyrics-karaoke-button')).toHaveAttribute('aria-pressed','false');expect(page.context().pages()).toHaveLength(1)
})
test('karaoke lyric seek responds before a delayed Apple acknowledgment and shows no button text',async({page})=>{
  await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-title-main').first().dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await page.locator('.lyrics-karaoke-button').click();await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-busy','false');
  await page.evaluate(()=>{(window as any).__miviClient.seekDelay=1000});const line=page.getByRole('button',{name:'第二句完整歌词',exact:true});await line.click();await expect(line).toHaveAttribute('aria-current','true',{timeout:200});
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.some((c:any)=>c.action==='command'&&c.payload.operation==='seek'&&c.payload.value===5))).toBe(true);
  await expect(page.locator('.lyrics-karaoke')).toHaveText('');await expect(page.locator('.lyrics-karaoke-button')).not.toHaveAttribute('title');
})
test('vocal capsule grows while dragging, saves the level, and supports keyboard endpoints',async({page})=>{
  await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-title-main').first().dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await page.locator('.lyrics-karaoke-button').click()
  const range=page.getByRole('slider',{name:'人声音量',exact:true}),capsule=page.locator('.karaoke-vocal-control');await expect(range).toBeEnabled();await expect(capsule).toHaveCSS('height','128px')
  await range.focus();await range.press('Home');await expect(range).toHaveValue('0');await range.press('End');await expect(range).toHaveValue('100')
  await range.press('ArrowDown');await expect(range).toHaveValue('99');
  const b=(await capsule.boundingBox())!;await page.mouse.move(b.x+b.width/2,b.y+25);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+100,{steps:8});await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-dragging','true');await expect(capsule).toHaveCSS('height','174px');
  await page.screenshot({path:'docs/screenshots/karaoke-vocal-drag.png'});await page.mouse.up();await expect(capsule).toHaveCSS('height','128px');expect(Number(await range.inputValue())).toBeLessThan(60)
  const saved=await range.inputValue();await page.locator('.lyrics-karaoke-button').click();await expect.poll(()=>page.evaluate(()=>(window as any).__miviClient.karaoke.token)).toBe('');await page.locator('.lyrics-karaoke-button').click();await expect(range).toHaveValue(saved)
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='start'))).toHaveLength(2)
})
test('karaoke capsule respects reduced motion while retaining the filled volume control',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-title-main').first().dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await page.locator('.lyrics-karaoke-button').click();await expect(page.locator('.karaoke-vocal-control')).toHaveCSS('transition-duration','0s');await expect(page.locator('.spark-one').first()).toHaveCSS('animation-name','none')
})
test('second microphone click truly stops AI; another click starts a new session with the saved level',async({page})=>{
  await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-title-main').first().dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await page.locator('.lyrics-karaoke-button').click();await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-busy','false');
  const original=await page.evaluate(()=>(window as any).__miviClient.karaoke);
  await page.locator('.lyrics-karaoke-button').click();await expect.poll(()=>page.evaluate(()=>(window as any).__miviClient.karaoke.token)).toBe('');
  const prepares=await page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='prepare').length);await page.waitForTimeout(250);
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='prepare').length)).toBe(prepares);
  await page.locator('.lyrics-karaoke-button').click();await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-busy','false');
  const after=await page.evaluate(()=>({state:(window as any).__miviClient.karaoke,calls:(window as any).__miviClient.calls.filter((c:any)=>c.karaoke)}));
  expect(after.state.token).not.toBe(original.token);expect(after.calls.filter((c:any)=>c.karaoke==='start')).toHaveLength(2);expect(after.calls.filter((c:any)=>c.karaoke==='mode')).toHaveLength(0);expect(after.calls.filter((c:any)=>c.karaoke==='stop')).toHaveLength(1);
})
test('old accompaniment packets and clock callbacks cannot undo a lyric seek',async({page})=>{
  await page.addInitScript(()=>{const Real=window.AudioWorkletNode;window.AudioWorkletNode=class extends Real{constructor(...args:ConstructorParameters<typeof AudioWorkletNode>){super(...args);(window as any).__outputNode=this}}});
  await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-title-main').first().dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await page.locator('.lyrics-karaoke-button').click();await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-busy','false');
  await page.evaluate(()=>{(window as any).__miviClient.seekDelay=1000});const line=page.getByRole('button',{name:'第二句完整歌词',exact:true});await line.click();
  await page.evaluate(()=>{
    const state=(window as any).__miviClient,packet={token:state.karaoke.token,epoch:state.karaoke.epoch,sampleRate:44100,overlap:2048,position:30,...Object.fromEntries(['left','right','originalLeft','originalRight'].map(key=>[key,new Float32Array(8192).fill(.1)]))};
    state.karaokeAudioListeners.forEach((listener:any)=>listener(packet));
    (window as any).__outputNode.port.onmessage({data:{generation:0,position:30,renderedFrames:100,queuedFrames:4000}});
  });
  await page.waitForTimeout(150);await expect(line).toHaveAttribute('aria-current','true');
})
test('transparent glass automatically expands on hover and returns to a circle while karaoke stays enabled',async({page})=>{
  await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-title-main').first().dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click();
  const capsule=page.locator('.karaoke-vocal-control'),control=page.locator('.lyrics-karaoke'),mic=page.locator('.lyrics-karaoke-button');
  await expect(capsule).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(capsule).toHaveCSS('height','44px');
  await mic.hover();await expect(control).toHaveAttribute('data-hovered','true');await expect.poll(()=>capsule.evaluate(n=>new DOMMatrixReadOnly(getComputedStyle(n).transform).a)).toBeGreaterThan(1.02);
  await mic.click();await expect(control).toHaveAttribute('data-active','true');await expect(capsule).toHaveCSS('height','128px');await expect(control).toHaveText('');
  const source=await page.evaluate(()=>(window as any).__miviClient.karaoke.token);
  await page.mouse.move(800,500);await expect(control).toHaveAttribute('data-expanded','false');await expect(capsule).toHaveCSS('height','44px');await expect(mic).toHaveAttribute('aria-pressed','true');
  await page.screenshot({path:'docs/screenshots/karaoke-glass-circle.png'});
  await mic.hover();await expect(control).toHaveAttribute('data-expanded','true');await expect(capsule).toHaveCSS('height','128px');
  await page.screenshot({path:'docs/screenshots/karaoke-glass-capsule.png'});
  expect(await page.evaluate(()=>(window as any).__miviClient.karaoke.token)).toBe(source);expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='start'))).toHaveLength(1);expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((c:any)=>c.karaoke==='mode'))).toHaveLength(0);
})
test('glass spring can reverse during a hover morph without snapping or changing playback',async({page})=>{
  await clientFixture(page);await page.getByRole('button',{name:'歌曲',exact:true}).click();await page.locator('.song-title-main').first().dblclick();await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await page.locator('.lyrics-karaoke-button').click();
  const capsule=page.locator('.karaoke-vocal-control');await page.mouse.move(800,500);await expect(capsule).toHaveCSS('height','44px');const box=(await capsule.boundingBox())!;
  await page.mouse.move(box.x+box.width/2,box.y+20);await page.waitForTimeout(70);const during=await capsule.evaluate(n=>n.getBoundingClientRect().height);expect(during).toBeGreaterThan(44);expect(during).toBeLessThan(134);
  await page.mouse.move(800,500);const reversed=await capsule.evaluate(n=>n.getBoundingClientRect().height);expect(Math.abs(reversed-during)).toBeLessThan(25);await expect(capsule).toHaveCSS('height','44px');await expect(page.locator('.lyrics-karaoke-button')).toHaveAttribute('aria-pressed','true');
})
