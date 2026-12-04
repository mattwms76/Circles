"""Finite isolated Web UI smoke. Every API request is intercepted; no production writes/account.
Uses the real local Metro bundle and a fresh headless browser context. This is Web, not native proof.
"""
import json,os,time,sys
from urllib.parse import urlsplit,parse_qs,unquote
from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:8081'
NOW='2026-11-13T09:00:00.000Z'
USER={'id':1,'openId':'synthetic-browser-only','name':'Synthetic Viewer','email':None,'loginMethod':None,'role':'user','createdAt':NOW,'updatedAt':NOW,'lastSignedIn':NOW}
PROFILE={'id':1,'name':'Synthetic Viewer','handle':'synthetic','bio':'','avatar':None,'cover':None,'followers':0,'following':0,'isFollowing':False}
counts={}
mode=sys.argv[1] if len(sys.argv)>1 else 'cap'
state={'create':0,'inputs':[]}
def result(v):return {'result':{'data':{'json':v}}}
def dispatch(proc,inp):
 counts[proc]=counts.get(proc,0)+1
 if proc=='auth.me':return result(USER)
 if proc=='social.profile':return result(PROFILE)
 if proc=='stories.status' or proc=='social.publicationStatus':return result({'ready':True})
 if proc=='onboarding.ageStatus':return result({'state':'accepted','band':'adult'})
 if proc=='platform.status':return result({'integration':'inactive'})
 if proc=='onboarding.status':return result({'userId':1,'interests':[],'step':'complete','completedAt':NOW})
 if proc=='stories.rail':return result({'viewerId':1,'ready':True,'serverTime':NOW,'groups':([{'author':{'id':1,'name':'Synthetic Viewer','handle':'synthetic','avatar':None},'count':1,'watchedCount':counts.get('stories.watch',0),'hasUnwatched':not counts.get('stories.watch',0),'latestAt':NOW,'latestExpiresAt':'2026-11-14T09:00:00.000Z'}] if state['create'] else []),'nextCursor':None})
 if proc=='stories.author':return result({'viewerId':1,'serverTime':NOW,'author':{'id':1,'name':'Synthetic Viewer','handle':'synthetic','avatar':None},'items':([{'id':999,'authorId':1,'circleId':None,'text':'Synthetic mounted story caption','media':None,'mediaType':'text','createdAt':NOW,'expiresAt':'2026-11-14T09:00:00.000Z','watched':bool(counts.get('stories.watch',0))}] if state['create'] else [])})
 if proc=='stories.watch':return result({'viewerId':1,'storyId':999,'success':True})
 if proc=='social.circles' or proc=='live.list':return result([])
 if proc=='social.feedPage' or proc=='social.profilesPage':return result({'items':[],'nextCursor':None})
 if proc=='stories.create':
  state['create']+=1;state['inputs'].append(inp)
  if mode=='cap':return {'error':{'json':{'message':'You can publish up to 30 stories in 24 hours','code':-32029,'data':{'code':'TOO_MANY_REQUESTS','httpStatus':429}}}}
  if mode=='retry' and state['create']==1:return {'error':{'json':{'message':'Synthetic response lost','code':-32603,'data':{'code':'INTERNAL_SERVER_ERROR','httpStatus':500}}}}
  return result({'viewerId':1,'storyId':999,'expiresAt':'2026-11-14T09:00:00.000Z'})
 return result({})
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
 ctx=browser.new_context(viewport={'width':390,'height':844})
 page=ctx.new_page()
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)[:200]))
 def route(r):
  u=urlsplit(r.request.url)
  if '/api/trpc/' in u.path:
   paths=unquote(u.path.split('/api/trpc/')[1]).split(',')
   raw=r.request.post_data if r.request.method=='POST' else parse_qs(u.query).get('input',['{}'])[0]
   try:data=json.loads(raw or '{}')
   except Exception:data={}
   values=[]
   for i,proc in enumerate(paths):
    inp=data.get(str(i),data) if isinstance(data,dict) else {}
    if isinstance(inp,dict):inp=inp.get('json',inp)
    values.append(dispatch(proc,inp))
   batch=parse_qs(u.query).get('batch')==['1']
   r.fulfill(status=200,content_type='application/json',body=json.dumps(values if batch else values[0]));return
  if '/api/' in u.path:r.abort();return
  if u.hostname not in ('127.0.0.1','localhost') or u.port!=8081:r.abort();return
  r.continue_()
 ctx.route('**/*',route)
 try:
  page.goto(BASE+'/create?mode=story',wait_until='domcontentloaded',timeout=120000)
  page.get_by_role('textbox').last.wait_for(timeout=90000)
  body=page.inner_text('body')
  print('initial_body',body[:2500])
  page.get_by_role('textbox').last.fill('Synthetic mounted story caption')
  button=page.get_by_role('button',name='Publish your story',exact=True)
  button.wait_for(timeout=20000)
  if not button.is_enabled():
   print('disabled_body',page.inner_text('body')[:3000]);raise AssertionError('Publication never became enabled in the synthetic fixture')
  button.click()
  page.wait_for_timeout(1500)
  if mode=='cap':
   print('after_cap_body',page.inner_text('body')[-2500:])
   assert state['create']==1
   assert page.get_by_role('button',name='Publish your story',exact=True).is_enabled(), 'Definitive cap rejection locked Publish'
   assert page.get_by_role('textbox').last.is_editable(), 'Definitive cap rejection locked draft'
   assert page.get_by_role('button',name='Close composer',exact=True).is_enabled(), 'Definitive cap rejection locked Close'
  else:
   if mode=='retry':
    retry=page.get_by_role('button',name='Retry publication',exact=True).last
    retry.wait_for(timeout=15000)
    assert retry.is_enabled()
    assert not page.get_by_role('textbox').last.is_editable(), 'Ambiguous publication must retain immutable draft'
    retry.click()
    page.wait_for_timeout(1500)
    assert state['create']==2
    assert state['inputs'][0]==state['inputs'][1], 'Replay changed the operation identity or payload'
   else:assert state['create']==1
   assert '/stories/1' in page.url
   page.get_by_text('Synthetic mounted story caption',exact=True).wait_for(timeout=15000)
   page.wait_for_timeout(1000)
   assert counts.get('stories.watch',0)==1, 'Visible loaded story did not persist exactly one watched acknowledgement'
   assert page.get_by_role('button',name='Close stories',exact=True).is_enabled()
  assert not any('Error' in e for e in errors),errors
  print(json.dumps({'isolated_web_ui':True,'production_requests':False,'scenario':mode,'passed':True,'create_calls':state['create'],'upload_calls':counts.get('social.upload',0),'runtime_errors':len(errors)}))
 finally:
  ctx.close();browser.close()
