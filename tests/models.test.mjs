import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Choice, standaloneCatalog, selectForTurn, requireModel, sameModel } from '../plugin/models.mjs'

const first = { provider: 'one', model: 'example' }
const second = { provider: 'two', model: 'example' }
const mock = {
  listProviders: () => [{id:'one',name:'A'},{id:'two',name:'B'},{id:'three',name:'C'}],
  async listModels(id) {
    if (id === 'three') throw Error('do not log private provider diagnostics')
    return [{id:'example',name:'Alpha',token:'private'}, {id:'vision',inputModalities:['image']}]
  },
  isModelInCatalog: async (provider,model)=>['one','two'].includes(provider)&&model==='example',
}

test('live catalog keeps exact provider pairs, omits private metadata and isolates failures',async()=>{
  const available=await standaloneCatalog(mock)
  assert.equal(available.partial,true)
  assert.deepEqual(available.models,[{...first,name:'Alpha',providerName:'A'},{...second,name:'Alpha',providerName:'B'}])
  assert.equal(sameModel(first,second),false)
  assert.doesNotMatch(JSON.stringify(available),/private/)
})

test('choice survives restart, ignores arbitrary options and refuses unknown or removed routes',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'companion-choice-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const state=new Choice(dir,first)
  assert.deepEqual(state.selected,first)
  const catalog=await standaloneCatalog(mock)
  state.save({...second,token:'private'},catalog)
  assert.equal(statSync(state.path).mode & 0o777,0o600)
  assert.deepEqual(JSON.parse(readFileSync(state.path)),second)
  assert.deepEqual(new Choice(dir,first).selected,second)
  assert.throws(()=>state.save({provider:'one',model:'vision'},catalog),/MODEL_UNAVAILABLE/)
  assert.deepEqual(state.selected,second)
  await assert.rejects(requireModel({...mock,isModelInCatalog:async()=>false},second),/MODEL_UNAVAILABLE/)
  writeFileSync(state.path,'{')
  assert.equal(new Choice(dir,first).selected,null)
})

test('new and resumed agents keep the current route until the next idle turn',async()=>{
  let active={...first,reasoningEffort:'low'}
  const events=[]
  const agent={status:'idle',model:{current:()=>active,select:v=>{active=v;events.push(v)}}}
  selectForTurn(agent,first)
  assert.equal(active.reasoningEffort,'low')
  agent.status='running'
  assert.throws(()=>selectForTurn(agent,second),/SESSION_BUSY/)
  assert.equal(events.length,0)
  agent.status='idle'
  selectForTurn(agent,await requireModel(mock,second))
  selectForTurn(agent,second)
  assert.deepEqual(events,[second])
  agent.model.select=()=>{}
  assert.throws(()=>selectForTurn(agent,first),/MODEL_UNAVAILABLE/)
})
