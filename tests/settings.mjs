import assert from 'node:assert/strict'
import {
  withinReservationLimit,
  budgetDefaults,
  outputTokens,
  cloudModel,
  localModel,
} from '../src/ai/settings.mjs'
import { isInterviewProposal } from '../cloud/interview.mjs'
import { defaultStage, stageFromCode, stages } from '../src/domain/stages.ts'
import { defaultEditorName } from '../src/domain/fields.ts'
assert.equal(defaultEditorName, '編集者')
assert.equal(defaultStage, 'ドラフト')
assert.equal(stages.length, 6)
assert.equal(stageFromCode('constructor'), '')
assert.equal(stageFromCode(null), '')
assert.equal(localModel, 'gpt-5-mini')
assert.equal(cloudModel.id, 'gpt-5.4-mini')
assert.deepEqual(outputTokens, { create: 4000, consult: 1000, revise: 2000 })
assert.deepEqual(budgetDefaults, { yen: 150, daily: 10, personal: 100, companyLimit: 100 })
assert.equal(withinReservationLimit(null, 150), false)
assert.equal(withinReservationLimit(40_000_000, 100), true)
assert.equal(withinReservationLimit(26_666_666, 150), true)
assert.equal(withinReservationLimit(26_666_667, 150), false)
for (let i = 0; i <= 7; i++)
  assert.equal(isInterviewProposal('interview-book-0' + i), i >= 1 && i <= 6)
assert.equal(isInterviewProposal('interview-book-01-extra'), false)
