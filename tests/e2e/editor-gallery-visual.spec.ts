import {test,expect} from '../helpers/editor-browser';

// Capture below the first screen too: a scroll-container screenshot alone
// silently omits the later block families from visual regression coverage.
const blocks=`
<h1>Block reference</h1><p>Text <span data-badge="success">New</span> <kbd>Ctrl</kbd> <code class="cmd">npm start</code> <span data-glossary="A short definition">Term</span></p>
<aside class="wiki-callout" data-callout="info"><h3>Information</h3><div class="wiki-callout-body"><p>Nested <strong>content</strong>.</p></div></aside>
<details class="wiki-spoiler" open><summary>Details</summary><p>Additional content.</p></details>
<a class="external-link-card" href="https://example.test" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-file-lines" aria-hidden="true"></i><span><strong>Documentation</strong><small>A link card.</small></span></a>
<section class="wiki-code-tabs"><section class="wiki-code-file" data-filename="example.js" data-language="javascript"><pre>const ready = true;</pre></section></section>
<details class="wiki-api" data-method="GET" data-path="/pages" open><summary>List pages</summary><div class="wiki-api-body"><p>Returns published pages.</p></div></details>
<section class="wiki-steps"><section class="wiki-step"><h3>Install</h3><div class="wiki-item-body"><p>Follow the guide.</p></div></section></section>
<section class="wiki-changelog"><section class="wiki-changelog-entry"><h3>2.0.4</h3><div class="wiki-item-body"><p><span data-badge="success">Added</span> New editor.</p></div></section></section>
<section class="wiki-faq"><details open><summary>Question</summary><div class="wiki-item-body"><p>Answer.</p></div></details></section>
<section class="wiki-tabs"><section class="wiki-tab"><h3>Windows</h3><div class="wiki-item-body"><p>Windows instructions.</p></div></section><section class="wiki-tab"><h3>Linux</h3><div class="wiki-item-body"><p>Linux instructions.</p></div></section></section>
<section class="wiki-columns"><section class="wiki-column"><h3>First</h3><div class="wiki-item-body"><p>First column.</p></div></section><section class="wiki-column"><h3>Second</h3><div class="wiki-item-body"><p>Second column.</p></div></section></section>
<section class="wiki-file-tree"><ul><li><details open><summary>project/</summary><ul><li><span>README.md</span></li></ul></details></li></ul></section>
<figure class="wiki-gallery" data-gallery="carousel"><figure><img src="/test-image.svg" alt="Gallery image"><figcaption>Image caption.</figcaption></figure></figure>
<figure class="wiki-before-after"><img src="/test-image.svg" alt="Before"><img src="/test-image.svg" alt="After"></figure>
<figure class="wiki-hotspots"><img src="/test-image.svg" alt="Image with a point"><span data-hotspot-x="50" data-hotspot-y="50">Point explanation.</span></figure>
<pre data-diagram="mermaid" data-title="Flow" data-description="Start to finish">flowchart LR
A[Start] --> B[Finish]</pre><div data-math="block">x^2 + y^2</div>
<time datetime="2000-01-01T00:00:00Z" data-countdown="true" data-zero="Finished">Date</time>
<p class="wiki-copyable">Copy this value</p><section class="wiki-variables"><h3>Variables</h3><p data-variable="host" data-default="localhost">Server</p></section><p>Connect to {host}.</p>
<ul class="wiki-reader-tasks"><li><input type="checkbox">Read the documentation</li></ul>
<p><a href="/attachments/0123456789abcdef0123456789abcdef">guide.pdf · 1 KB</a></p><hr>
<div class="wiki-page-embed" data-page-id="1">Embedded page</div>
<figure class="wiki-iframe"><iframe src="https://www.youtube-nocookie.com/embed/example" title="Video" width="960" height="540"></iframe><figcaption>Embedded video</figcaption></figure>`;

for(const theme of ['light','dark'])for(const width of [390,1440])test(`complete block reference ${theme} ${width}`,async({page,wiki})=>{
  test.setTimeout(60000);
  await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(value=>localStorage.setItem('txwiki.theme',value),theme);
  await page.route('https://www.youtube-nocookie.com/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local video fixture</title><body style="background:#18181b;color:white">Video preview</body>'}));
  await page.route('**/api/page-embed/1**',route=>route.fulfill({json:{page:{id:1,slug:'home',title:'Home',excerpt:'Live page excerpt.',image:'/test-image.svg'}}}));
  await wiki.edit();await wiki.set(blocks);const frame=await wiki.preview();
  const project = test.info().project.name;
  const linuxWebKitDesktop = process.platform === 'linux' && project === 'webkit' && width === 1440;
  const linuxWebKitMobileLight = process.platform === 'linux' && project === 'webkit' && width === 390 && theme === 'light';
  const linuxFirefoxLight = process.platform === 'linux' && project === 'firefox' && theme === 'light';
  const screenshotHeight=width===390?4010:4860;
  const screenshotWidth = width === 390 ? 330 : linuxWebKitDesktop ? 926 : undefined;
  if (linuxWebKitDesktop || linuxFirefoxLight || linuxWebKitMobileLight) {
    const diagram = frame.getByRole('img', { name: 'Mermaid', exact: true }).locator('svg');
    await expect(diagram).toBeVisible();
    await expect(diagram).toContainText('Finish');
    await page.evaluate(() => document.fonts.ready);
  }
  await frame.evaluate((element:HTMLElement,{height,fixedWidth})=>{const width=fixedWidth??element.getBoundingClientRect().width;document.body.append(element);for(const other of [...document.body.children])if(other!==element&&(other as HTMLElement).style)(other as HTMLElement).style.display='none';document.body.style.overflow='visible';document.body.style.height='auto';document.documentElement.style.overflow='visible';element.style.cssText=`display:block;position:absolute;left:0;top:0;width:${width}px;max-height:none;height:${height}px!important;overflow:visible;`;},{height:screenshotHeight,fixedWidth:screenshotWidth});
  await expect(frame.locator('.katex')).toBeVisible();await expect(frame.getByRole('img',{name:'Mermaid',exact:true}).locator('svg')).toContainText('Start');await expect(frame.locator('.wiki-page-embed')).toContainText('Live page excerpt.');
  const tab=frame.getByRole('tab',{name:'Windows',selected:true});await expect(tab).toBeVisible();await expect(tab).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const video=await frame.locator('iframe').boundingBox();expect(Math.abs(video!.width/video!.height-16/9)).toBeLessThan(.05);
  await frame.locator('iframe').evaluate((element:HTMLIFrameElement)=>element.loading='eager');await expect(frame.frameLocator('iframe').getByText('Video preview')).toBeVisible();
  await frame.locator('img').evaluateAll(images=>images.forEach((image:HTMLImageElement)=>image.loading='eager'));
  await expect.poll(()=>frame.locator('img').evaluateAll(images=>images.every((image:HTMLImageElement)=>image.complete&&image.naturalWidth>0))).toBe(true);await page.evaluate(()=>document.fonts.ready);
  const linuxChromiumMobile = process.platform === 'linux' && project === 'chromium' && width === 390;
  const platformSuffix = linuxChromiumMobile || linuxWebKitDesktop || linuxFirefoxLight ? '-linux' : '';
  await expect(frame).toHaveScreenshot(`all-blocks-${theme}-${width}${platformSuffix}.png`,{animations:'disabled',maxDiffPixelRatio:.01});
});
