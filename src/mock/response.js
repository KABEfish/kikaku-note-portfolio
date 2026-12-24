import { longId } from './ids.ts'

import { consult } from './scenarios.js'
export function createMockResponse(
  { samples, scenarios, verificationCases },
  failures,
  hasSession,
) {
  return async function mockResponse(proposal) {
    // オフラインではサーバーの代わりに待ち時間と初回エラーを再現する。
    if (!hasSession) {
      await new Promise((resolve) => setTimeout(resolve, 550))
      if (proposal.chat.at(-1) === '/error' && !failures.has(proposal.id))
        return Response.json({ code: 'MOCK_ERROR' }, { status: 502 })
    }
    if (proposal.id === longId)
      return Response.json({
        answer: 'モックの追記です。会話履歴に追加しました。企画書の内容はそのままです。',
        drafts: [],
        suggestions: [],
        question: null,
      })
    if (proposal.scenario != null) {
      const message = proposal.chat.at(-1)
      const example = verificationCases.find((item) => item[1] === message)
      if (example)
        return Response.json({ answer: example[2], drafts: [], suggestions: [], question: null })
      const step = scenarios[proposal.scenario].steps.find(([q]) => q === message)
      const drafts = Object.entries(step?.[2] || {}).map(([key, value]) => ({ key, value }))
      const answer =
        message === consult
          ? '読者の前提知識に幅が出て、事例の焦点がぼやける可能性があります。今回は相談のみで、企画書は変更していません。'
          : !step
            ? 'モックでは発言例を選んで送信してください。本文は変更していません。'
            : drafts.every((d) => d.value === proposal[d.key])
              ? 'すでに同じ内容なので、新しい版は作成しません。'
              : step[1]
      return Response.json({ answer, drafts, suggestions: [], question: null })
    }
    const excel = /excel|エクセル/i.test(proposal.chat[0])
    const { title, copy, target, overview, purpose } = samples[0]
    const draft = excel
      ? {
          title,
          subtitle: '壊さずに読み解き、直し、次の人に渡すまで',
          copy,
          target,
          overview,
          purpose,
        }
      : {
          subtitle: '決裁者の視点で書き直す、社内提案の実践講座',
          title: 'なぜ、あなたの企画は通らないのか',
          copy: '決裁者が知りたいのは、アイデアの先にある判断材料だ。',
          target: '社内で企画を提案する若手・中堅社員',
          overview:
            '「面白いけど、もう少し詰めて」と差し戻された企画書を、決裁者の視点で読み直す。新商品の販促案を例に、顧客の課題、費用、期待する成果を一枚にまとめる過程を追う。',
          purpose:
            '差し戻しの理由を自分で特定し、次の会議で何を決めてほしいかを説明できるようにする。',
        }
    const chapters = (
      excel
        ? ['原本を残す', '合計の根拠を追う', '次の人に渡す']
        : ['差し戻しの理由を探る', '判断材料をそろえる', '会議の冒頭で結論を伝える']
    ).map((title, i) => ({
      number: i + 1,
      title,
      content: [
        '失敗例を読み、問題点を洗い出す。',
        '修正前と修正後を見比べる。',
        '自分の仕事に使えるチェック表を作る。',
      ][i],
    }))
    const first = proposal.chat.length === 1
    const message = proposal.chat.at(-1)
    const applyOutcome = message === '到達点を追加' || message === '/error'
    if (!first && !applyOutcome)
      return Response.json({
        answer: '検討内容を記録しました。本文に反映する場合は、対象と変更内容を指定してください。',
        drafts: [],
        suggestions: [],
        question: 'どの項目をどう変更しますか？',
      })
    return Response.json({
      answer: first
        ? 'モックの草案です。読者の困りごとを起点に、全3章で構成しました。'
        : 'モックの修正例です。読者の到達点を具体化しました。',
      drafts: Object.entries(
        first
          ? { ...draft, chapters }
          : {
              outcome: excel
                ? '月次表の修正前後の差額を伝票ごとに説明できる。'
                : '決裁者が判断するための費用と期待効果を一枚にまとめられる。',
            },
      ).map(([key, value]) => ({ key, value })),
      suggestions: first
        ? [{ key: 'priceTaxIncluded', proposal: '税込2,200円', reason: '演習資料付きの想定例' }]
        : [],
      question: first ? '読者の経験をどの程度に設定しますか？' : null,
    })
  }
}
