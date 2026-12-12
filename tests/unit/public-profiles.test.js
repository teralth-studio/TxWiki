const {test}=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const {sanitizeBiography,ensurePublicProfileSchema,profileAvatarAccess}=require('../../scripts/public-profiles');
const {startPublicProfileServer}=require('../helpers/public-profile-server.cjs');
const flags=['show_name','show_email','show_avatar','show_role','show_joined','show_presence','show_followers','show_activity'];
const settings=(extra={})=>({is_public:true,biography:'<p>Hello <strong>reader</strong></p>',...Object.fromEntries(flags.map(key=>[key,false])),feed_policy:'nobody',...extra});
test('biography sanitation excludes script, advanced blocks, foreign images and dangerous CSS/links',()=>{
  const html=sanitizeBiography('<script>alert(1)</script><p onclick="bad()" style="color:#fff;background-image:url(https://evil.test)">Safe <a href="javascript:alert(1)">link</a></p><img src="/api/users/2/images/'+ 'a'.repeat(32)+'"><span data-math="inline">text</span><iframe src="https://evil.test"></iframe><table><tr><td colspan="999">cell</td></tr></table>',1);
  assert.doesNotMatch(html,/<script|onclick|javascript:|background-image|data-math|iframe|src=/);assert.match(html,/color:#fff/);assert.match(html,/colspan="20"/);assert.throws(()=>sanitizeBiography('x'.repeat(30001),1));
});
test('profile avatars are gated at direct media delivery', async () => {
  const avatar = '/media/aaaaaaaaaaaaaaaa.png';
  const publicRow = { user_id: 1, is_public: 1, show_avatar: 1, verified_at: '2026-01-01' };
  const hiddenRow = { user_id: 1, is_public: 1, show_avatar: 0, verified_at: '2026-01-01' };
  const privateRow = { user_id: 1, is_public: 0, show_avatar: 1, verified_at: '2026-01-01' };
  const queryFor = row => async () => [row];

  assert.deepEqual(await profileAvatarAccess({ filename: avatar, viewerId: undefined, query: queryFor(publicRow) }), { managed: true, allowed: true, public: false });
  assert.deepEqual(await profileAvatarAccess({ filename: avatar, viewerId: 2, query: queryFor(hiddenRow) }), { managed: true, allowed: false, public: false });
  assert.deepEqual(await profileAvatarAccess({ filename: avatar, viewerId: 2, query: queryFor(privateRow) }), { managed: true, allowed: false, public: false });
  assert.deepEqual(await profileAvatarAccess({ filename: avatar, viewerId: 1, query: queryFor(privateRow) }), { managed: true, allowed: true, public: false });
  assert.deepEqual(await profileAvatarAccess({ filename: '/media/branding.webp', viewerId: undefined, query: async () => [] }), { managed: false, allowed: true, public: true });
});
test('public profiles enforce privacy, feed rules, ownership, pagination, replies, uploads and activity',async t=>{
  const notifications = [], followers = [];
  const fixture=await startPublicProfileServer({
    notifyFeedActivity: async ({ owner, actor, isReply, message }) => notifications.push([owner.user_id, actor.id, isReply, message]),
    notifyFollower: async ({ owner, actor }) => followers.push([owner.user_id, actor.id]),
  });t.after(fixture.close);
  let cookie='',csrf='';
  const request=async(url,method='GET',body,headers={})=>{
    const multipart=body instanceof FormData;
    const res=await fetch(fixture.origin+url,{method,headers:{cookie,origin:fixture.origin,'x-csrf-token':csrf,...(!multipart?{'content-type':'application/json'}:{}),...headers},body:body===undefined?undefined:multipart?body:JSON.stringify(body)});
    if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];return res;
  };
  const login=async id=>{await request('/fixture/session/'+id,'POST');csrf=(await(await request('/api/auth/me')).json()).csrfToken;};
  const logout=async()=>{await request('/fixture/logout','POST');cookie='';csrf=(await(await request('/api/auth/me')).json()).csrfToken;};
  const set=async value=>{const res=await request('/api/profile/public','PUT',value);assert.equal(res.status,200,await res.clone().text());};
  assert.equal((await request('/api/users/1')).status,404);assert.equal((await request('/api/profile/public')).status,401);
  await login(1);await request('/api/profile/public');await ensurePublicProfileSchema(fixture.pool);
  assert.equal((await request('/api/profile/public','PUT',settings(),{'x-csrf-token':''})).status,403);
  await set(settings({show_followers:true}));
  await fixture.query('INSERT IGNORE INTO user_profiles (user_id,full_name,avatar) VALUES (?,?,?)',[1,'Secret Name','/media/aaaaaaaaaaaaaaaa.png']);
  await logout();let res=await request('/api/users/1');let text=await res.text();assert.equal(res.headers.get('cache-control'),'private, no-store');assert.doesNotMatch(text,/user1@example|Secret Name|password_hash|two_factor|avatar/);assert.match(text,/reader/);
  assert.equal((await request('/api/users/1%20OR%201=1')).status,404);
  assert.equal((await request('/api/users/1/activity')).status,404);
  assert.equal((await request('/api/users/1/feed','POST',{body:'guest'})).status,401);
  await login(2);await request('/api/profile/public');await set(settings({show_followers:true,feed_policy:'everyone'}));
  assert.equal((await request('/api/users/1/feed','POST',{body:'Not allowed'})).status,403);
  assert.equal((await request('/api/users/1/follow','POST',{})).status,200);
  assert.equal((await request('/api/users/1/follow','POST',{})).status,200);
  assert.equal((await(await request('/api/users/1')).json()).profile.followers,1);
  assert.equal((await request('/api/users/2/follow','POST',{})).status,400);
  assert.deepEqual(followers, [[1, 2]]);
  await login(1);await set(settings({feed_policy:'following',show_followers:true,show_activity:true,show_presence:true}));
  await login(2);assert.equal((await request('/api/users/1/feed','POST',{body:'Not followed by owner'})).status,403);
  await login(1);assert.equal((await request('/api/users/2/follow','POST',{})).status,200);
  await login(2);res=await request('/api/users/1/feed','POST',{body:'<script>untrusted text</script>'});assert.equal(res.status,201);const post=(await res.json()).id;
  const [baseUser]=await fixture.query('SELECT password_hash FROM users WHERE id=1');await fixture.query('INSERT INTO users (id,email,username,password_hash,verified_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)',[3,'user3@example.test',fixture.usernames[2]+'third',baseUser.password_hash]);
  await login(3);assert.equal((await request('/api/users/1/feed/'+post,'DELETE')).status,403);
  await login(1);await request('/api/users/2/follow','DELETE',{});await login(2);assert.equal((await request('/api/users/1/feed','POST',{body:'Permission revoked'})).status,403);await login(1);await request('/api/users/2/follow','POST',{});
  await login(2);
  assert.equal((await request('/api/users/1/feed','POST',{body:'Invalid reply',parentId:0})).status,404);
  const readerReply = await request('/api/users/1/feed','POST',{body:'  Reader reply  ',parentId:post});
  assert.equal(readerReply.status,201);
  const threads = await (await request('/api/users/1/feed')).json();
  assert.equal(threads.total,1);
  assert.equal(threads.posts[0].replies[0].body,'Reader reply');
  assert.deepEqual(notifications, [[1,2,false,'<script>untrusted text</script>'],[1,2,true,'Reader reply']]);
  await login(1);res=await request('/api/users/1/feed','POST',{body:'Owner reply',parentId:post});assert.equal(res.status,201);const reply=(await res.json()).id;
  assert.equal((await request('/api/users/2/feed','POST',{body:'cross-profile',parentId:post})).status,404);
  assert.equal((await request('/api/users/1/feed','POST',{body:'deep reply',parentId:reply})).status,404);
  assert.equal(notifications.length,2);
  for(let i=0;i<11;i++)assert.equal((await request('/api/users/1/feed','POST',{body:'Post '+i})).status,201);
  assert.equal((await(await request('/api/users/1/feed?page=2')).json()).posts.length,2);
  assert.equal((await request('/api/users/1/feed?page=1%20UNION')).status,400);
  const bytes=await sharp({create:{width:30,height:20,channels:3,background:'#8090a0'}}).png().toBuffer();
  const upload=()=>{const form=new FormData();form.append('image',new Blob([bytes],{type:'image/png'}),'banner.png');return form;};
  res=await request('/api/profile/public/banner','POST',upload());assert.equal(res.status,200);const banner=(await res.json()).url;assert.equal((await request(banner)).status,200);
  res=await request('/api/profile/public/images','POST',upload());assert.equal(res.status,200);const image=(await res.json()).url;
  await set(settings({biography:`<p>Bio<img src="${image}"></p>`,show_activity:true,show_presence:true,show_followers:true,show_email:true,show_name:true}));
  await logout();assert.equal((await request(banner)).headers.get('content-type'),'image/png');assert.equal((await request(image)).status,200);text=await(await request('/api/users/1')).text();assert.match(text,/user1@example.test/);assert.match(text,/Secret Name/);
  await login(1);await set(settings({is_public:false,show_activity:false,show_followers:false}));await logout();
  for(const url of ['/api/users/1','/api/users/1/feed','/api/users/1/followers','/api/users/1/activity',banner,image])assert.equal((await request(url)).status,404,url);
  await login(2);assert.equal((await request('/api/users/1/feed/'+post,'DELETE')).status,404);
  await login(1);await set(settings({show_activity:true,show_followers:true}));
  const followList=await(await request('/api/users/1/followers')).json();assert.equal(followList.users[0].username,fixture.usernames[2]);
  await login(2);await set(settings({is_public:false}));await login(1);assert.equal((await(await request('/api/users/1/followers')).json()).users[0].private,true);
  const privateFollowing=(await(await request('/api/users/1/following')).json()).users[0];assert.equal(privateFollowing.private,true);assert.equal(privateFollowing.id,2);
  await login(3);assert.equal((await(await request('/api/users/1/following')).json()).users[0].id,undefined);await login(1);assert.equal((await request('/api/users/2/follow','DELETE',{})).status,200);assert.equal((await(await request('/api/users/1/following')).json()).total,0);
  assert.equal((await request('/api/users/1/feed/'+post,'DELETE')).status,200);assert.equal((await fixture.query('SELECT id FROM profile_feed WHERE id=? OR parent_id=?',[post,post])).length,0);
  await request('/api/profile');
  await assert.doesNotReject(async()=>{const end=Date.now()+1500;while(Date.now()<end){const result=await(await request('/api/users/1/activity')).json();if(result.activity.length){assert.ok(result.activity.every(item=>['reading_documentation','viewing_profile','editing_profile','editing_documentation','managing_settings'].includes(item.action)));return;}await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Activity was not recorded');});
  const bad=new FormData();bad.append('image',new Blob(['<svg onload="alert(1)"></svg>'],{type:'image/png'}),'bad.png');assert.equal((await request('/api/profile/public/banner','POST',bad)).status,400);
});

test('public profile page metadata hides private identities and invalid categories',async()=>{
  const fs=require('node:fs'),vm=require('node:vm');const source=fs.readFileSync('server.js','utf8');const start=source.indexOf('async function publicPageMetadata(req)');const end=source.indexOf('\nconst sendAppIndex',start);assert.ok(start>0&&end>start);
  let row={username:'Author',is_public:1,show_activity:0,show_followers:0};const context={query:async sql=>sql.startsWith('SELECT slug,home_page_slug FROM spaces')?[]:[row]};vm.runInNewContext(source.slice(start,end)+'\nglobalThis.readMetadata=publicPageMetadata;',context);
  const read=(url,user)=>context.readMetadata({path:url,session:{user}});
  assert.equal((await read('/profile/1')).title,'Author');assert.equal((await read('/profile/1')).canonicalPath,'/profile/1');assert.equal((await read('/user/1')).canonicalPath,'/profile/1');assert.equal((await read('/profile/public')).notFound,true);assert.equal((await read('/profile/settings')).notFound,true);assert.equal((await read('/profile/1/activity')).notFound,true);assert.equal((await read('/profile/1/followers')).notFound,true);
  assert.equal((await read('/settings/public')).noindex,true);assert.equal((await read('/settings/public')).canonicalPath,'/settings/public');
  row={...row,is_public:0};assert.equal((await read('/profile/1')).notFound,true);assert.equal((await read('/profile/1',{id:1})).noindex,true);assert.equal((await read('/profile/1/unknown')).notFound,true);assert.equal((await read('/profile/NaN')).notFound,true);
});
