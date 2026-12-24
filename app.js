import { fullId, longId } from './src/mock/ids.ts'
import {
  display,
  basicTable,
  proofField,
  outputRows,
  exportName,
  printLabels,
  units,
} from './src/output/format.js'
import { paginate } from './src/output/pagination.js'
import { exportWord } from './src/output/word.js'
import { normalizeHistory } from './src/domain/versions.ts'
import { createScenarios, consult } from './src/mock/scenarios.js'
import { createMockResponse } from './src/mock/response.js'
import {
  addBasicSamples,
  addFullExample,
  addDialogueExample,
  addHistoryExamples,
} from './src/mock/samples.js'

async function rejectMockResponse() {
  throw new Error('実APIモードでは固定応答を利用できません')
}

// サンプルと出力専用の処理。画面の起動や購読は行わない。
/**
 * @param {import('./src/application/pageServices').Item[]} proposals
 * @param {string} userName
 * @param {boolean} isLiveMode
 * @param {ReadonlyMap<string,string>} failures
 * @param {boolean} hasSession
 * @returns {import('./src/application/services').Assets} */
export function createAssets(proposals, userName, isLiveMode, failures, hasSession) {
  // 基本例には保存済み企画と同じ履歴補完を行い、版付きの例はその後に追加する。
  const mock = isLiveMode ? null : createScenarios()
  if (mock) addBasicSamples(proposals, userName, mock.samples)
  for (const proposal of proposals)
    if (!Object.hasOwn(proposal, 'editor')) proposal.editor = userName
  for (const proposal of proposals) normalizeHistory(proposal)
  if (mock) {
    addFullExample(proposals, userName)
    addDialogueExample(proposals, userName)
    addHistoryExamples(proposals, userName, mock.scenarios)
  }
  return {
    longId,
    fullId,
    display,
    basicTable,
    proofField,
    outputRows,
    paginate,
    exportName,
    exportWord,
    scenarios: mock?.scenarios ?? [],
    consult,
    verificationCases: mock?.verificationCases ?? [],
    printLabels,
    units,
    mockResponse: mock ? createMockResponse(mock, failures, hasSession) : rejectMockResponse,
  }
}
