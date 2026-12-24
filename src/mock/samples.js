import { defaultStage } from '../domain/stages.ts'
import { makeVersion, snapshot } from '../domain/versions.ts'
import { calculateTaxIncluded } from '../domain/price.ts'
import { fullId, longId, basicSampleId, historySampleId } from './ids.ts'

function updatePrice(proposal) {
  proposal.priceTaxIncluded = calculateTaxIncluded(proposal)
}

// IDは保存済みの企画やブックマークにも使う。編集済みなら初期化しない。

export function addBasicSamples(proposals, userName, samples) {
  samples.forEach(({ title, copy, target, overview, purpose, chat }, i) => {
    const id = basicSampleId(i)
    if (!proposals.some((proposal) => proposal.id === id))
      proposals.push({
        id,
        title,
        copy,
        editor: userName,
        target,
        overview,
        purpose,
        chat: [...chat],
        updated: Date.UTC(2026, 11, 15 - i, 3),
      })
  })
}

export function addFullExample(proposals, userName) {
  if (!proposals.some((proposal) => proposal.id === fullId)) {
    const proposal = {
      id: fullId,
      updated: Date.UTC(2026, 11, 16, 7),
      stage: '会議提出',
      manual: {},
      title: '前任者のExcelを引き継ぐ技術',
      subtitle: '壊さずに読み解き、直し、次の人に渡すまで',
      copy: '前任者が残したExcel、どのセルなら書き換えていい？',
      editor: userName,
      submittedOn: '2026-12-16',
      genre: 'IT',
      releaseOn: '2027-09-10',
      priceBase: '2000',
      taxRate: '10',
      firstPrint: '3000',
      overview:
        '月次報告の締切まであと3日。前任者の集計表を開くと、同じ列に数式と手入力の数字が混在している。上書きしてよいのか、例外処理なのか。前任者とはもう連絡が取れない。\n\n読者は架空の営業部の後任者となり、1冊を通して月次売上表を調べ、翌月分を作り、引き継ぎ用の手順書を残す。',
      target:
        'SUMやフィルターは使えるが、人が作ったブックの修正には自信がない営業事務・経理・総務の担当者。Windows版 Microsoft 365 の Excel を想定。',
      purpose:
        '10月の異動を前に、引き継ぐ側と渡す側の両方に届ける。翌春の新人研修でも使えるように、演習は1章ずつ完結させる。',
      outcome:
        '原本を残して修正箇所を特定し、修正前後の差額を伝票単位で説明できる。翌月も使える点検表を1枚仕上げる。',
      comparables: JSON.stringify([
        {
          title: '営業事務のためのExcel実務帳',
          publisher: '若葉実務出版',
          author: '木村 航',
          month: '2025-04',
          price: 1980,
          sales: 7400,
        },
        {
          title: '月次集計のミスを防ぐExcel演習',
          publisher: '七葉書房',
          author: '原田 理恵',
          month: '2026-02',
          price: 2090,
          sales: 4200,
        },
      ]),
      differentiation:
        '類書は自分で表を作る手順や集計ミスの予防を扱う。本書では他人が作った表から始め、手入力の例外を残すか修正するかを、伝票と照らして判断する。各章に誤りを仕込んだ教材と検算用の正解表を用意する。',
      authors: JSON.stringify([
        {
          rank: 1,
          name: '青木 梓',
          affiliation: 'あおば業務改善室',
          work: '営業部門の集計表を改修し、月次業務の手順書を整備。',
          reason: '例外処理を残すか修正するかの判断を実例で書ける。',
          status: '未打診',
        },
        {
          rank: 2,
          name: '森田 亮',
          affiliation: '実務研修ラボ',
          work: '経理担当者向けのExcel研修教材を制作。',
          reason: '初学者の誤操作を再現し、段階別の演習を設計できる。',
          status: '未打診',
        },
      ]),
      structure:
        '各章は依頼メールから始まり、調査、修正、検算、上司への報告と進む。読者が手を動かした後に見落としやすい箇所を解説する。',
      chapters: JSON.stringify(
        [
          ['触る前に原本を残す', '作業用コピーを作り、先月の確定値と照合する。'],
          ['合計金額の出どころを追う', '提出シートから明細までさかのぼり、参照関係を図にする。'],
          [
            '数式の途中にある手入力を疑う',
            '値引きの例外と上書きミスを伝票で見分け、確認票を作る。',
          ],
          [
            '月を替えたら売上が消えた',
            '追加した明細が集計範囲に含まれるか、件数と金額で検算する。',
          ],
          ['修正結果を説明する', '差額の原因を明細別にまとめ、未確認の項目を明記する。'],
          ['次の担当者に渡す', '更新順、触らないセル、異常時の連絡先を1枚にまとめる。'],
        ].map(([title, content], i) => ({ number: i + 1, title, content })),
      ),
      extras:
        '架空の売上台帳、伝票一覧、各章の開始ファイルと解答例、引き継ぎシートをダウンロード提供する。',
      format: 'A5判',
      pages: '224',
      colors: '本文2色',
      binding: '並製',
      ebook: 'あり',
      bookstore: 'Excel実務書の棚に置き、手入力セルを探す第3章の演習を店頭POPで紹介する。',
      ecommerce: '第3章の試し読みと練習ファイルを公開し、検算までの流れを体験できるようにする。',
      corporate:
        '異動者研修用の試読資料と講師用進行案を用意し、研修会社に導入時期と必要部数を聞く。',
      otherPromotion:
        '異動シーズンに合わせ、引き継ぎ前の点検表を編集部のメールマガジンで配布する。',
      financialPlan:
        '試算例。初版3,000部のうち2,100部を販売し、出版社の受取額を本体価格の70%と仮定。収入294万円から制作・印刷・印税・販促費計240万円を引いた差額は54万円。電子版と間接費は含まない。',
      chat: [
        'Excelの引き継ぎをテーマに、企画会議に提出できる形にまとめたい。',
        '全項目の記入例です。類書、実売、著者候補、収支は架空のデータです。',
      ],
    }
    updatePrice(proposal)
    proposal.versions = [makeVersion(snapshot(proposal), '全項目の記入例', 2, proposal.updated)]
    proposals.push(proposal)
  }
}

export function addDialogueExample(proposals, userName) {
  if (!proposals.some((proposal) => proposal.id === longId)) {
    const proposal = {
      id: longId,
      editor: userName,
      updated: Date.UTC(2026, 11, 12, 6),
      manual: {},
      chat: [],
      versions: [],
      stage: defaultStage,
    }
    const turns = [
      [
        '企画会議で何度も差し戻される人のための本を作りたい。',
        '会議を終えた直後の場面から始めましょう。「面白いけど、もう少し詰めて」と言われた主人公が、企画書を一枚ずつ直す構成です。',
        {
          title: '企画書の直し方',
          overview:
            '新商品の販促企画を差し戻された担当者が、次の会議までに提案を組み直す過程を追う。',
        },
      ],
      [
        '新人より、何度か提案している人かな。',
        'すでに書式を知っている読者なら、どの判断材料が足りないかを探す演習から入れます。',
      ],
      [
        '入社3〜5年目の企画担当者に決定。',
        '社内提案の経験がある人に絞りました。',
        { target: '社内提案の経験があり、採否の理由をつかめずにいる入社3〜5年目の企画担当者。' },
      ],
      [
        '一冊を通して同じ企画を扱いたい。',
        '最初の提案と最終稿の違いが見えるように、章ごとに同じ企画書を一か所ずつ直しましょう。',
        { structure: '一つの販促企画を題材に、原案、上司の指摘、修正案を各章で見比べる。' },
      ],
      [
        '題材は何がいい？',
        '駅前の書店で実用書フェアを開く例なら、売り場の面積、予算、販売冊数を具体的な数字で扱えます。',
      ],
      [
        '書店の例で。棚を一つ空ける交渉から始めよう。',
        '今の棚を残す案との比較が必要になります。ここが最初の演習になります。',
        {
          overview:
            '駅前の書店で実用書フェアを提案した担当者が、既存の棚を一つ空ける理由を問われる。店長の指摘を手がかりに、来店客の観察、採算の試算、実施後の検証までを一枚にまとめ直す。',
        },
      ],
      [
        'タイトルも見直したい。候補を出して。',
        '①その企画、なぜ通らない？\n②差し戻しから始める企画書\n③店長、その棚をください。\n書店以外の読者にも届けるなら②を推します。',
      ],
      [
        '2番でいこう。',
        '一度提案したことのある人が、自分の悩みとして捉えやすいタイトルです。',
        { title: '差し戻しから始める企画書' },
      ],
      [
        '帯にはあの上司のセリフを入れたい。',
        '「もう少し詰めて」と言われた後の戸惑いを、問いの形にしました。',
        { copy: '「もう少し詰めて」って、どこを？' },
      ],
      [
        '読後にできるようになることは？',
        '曖昧な指摘を次の調査や修正につなげる力です。例えば「根拠が弱い」を「同じ棚の昨年実績と比べる」に変換します。',
      ],
      [
        'それを到達点に反映して。',
        '演習の最後に、次の行動を自分の言葉で書く課題を置きます。',
        {
          outcome:
            '曖昧な指摘を具体的な調査項目に変え、次の会議で判断してほしいことを一文で伝えられる。',
        },
      ],
      [
        '目次を4章で考えて。',
        '店長の問いを章題にして、各章の終わりに企画書の一部を完成させます。',
        {
          chapters: JSON.stringify(
            [
              '誰に売るの？',
              '今の棚ではダメなの？',
              '何冊売れば元が取れる？',
              'いつまで続けるの？',
            ].map((title, i) => ({
              number: i + 1,
              title,
              content: [
                '来店客の行動を観察する。',
                '既存棚とフェアの案を比較する。',
                '損益分岐点を計算する。',
                '継続と撤退の条件を決める。',
              ][i],
            })),
          ),
        },
      ],
      [
        '数字が苦手な読者もいると思う。',
        '第3章では、まず本を一冊売ったときに残る金額を図にして、固定費を回収する冊数へ進むと理解しやすくなります。',
      ],
      [
        '試算できるExcelを付けて。',
        '入力するセルに色を付け、記入例と白紙の二つを用意します。',
        { extras: '販売冊数と費用を入力して採算を比較するExcelシート（記入例・白紙）。' },
      ],
      [
        '価格の目安は？',
        '演習シートと事例を含め、本体1,800円を仮案にします。仕様が決まったら再検討しましょう。',
      ],
      [
        '本体1,800円、A5判、192ページで仮置き。',
        '本文は見開きで修正前後の比較ができる分量を想定します。',
        { priceBase: '1800', format: 'A5判', pages: '192', genre: 'ビジネス' },
      ],
      [
        '既存の企画書の本との違いを整理して。',
        '同じ原稿を直す過程を見せる点に焦点を当てました。',
        {
          differentiation:
            '最初の提案から再提出まで、店長の指摘に応じて同じ企画書が変わる過程を追体験できる。',
        },
      ],
      [
        '書店の店頭で面白い見せ方はないかな。',
        '帯の問いと連動させて、読者に「あなたならどこを直す？」と問いかけるPOPはどうでしょう。',
      ],
      [
        'そのPOP案を採用。',
        '実際の売り場で、書店の棚を題材にした企画を読んでもらえます。',
        {
          bookstore:
            '差し戻された企画書をPOPに印刷し、「あなたならどこを直す？」と問いかける。第1章の試し読みへ誘導する。',
        },
      ],
      [
        '次回の会議までに確認することをまとめて。',
        '残る確認は3点です。\n① 書店への取材と掲載許可\n② 第3章の試算シートの検算\n③ 修正前後を見開きで読めるかの確認\n\nまずは第1章の見開きを一つ試作すると、会議で誌面のイメージを共有できます。',
      ],
    ]
    turns.forEach(([q, a, patch], i) => {
      proposal.chat.push(q, a)
      if (!patch) return
      Object.assign(proposal, patch)
      updatePrice(proposal)
      proposal.versions.push(
        makeVersion(
          snapshot(proposal),
          'モック更新',
          proposal.chat.length,
          proposal.updated - (turns.length - 1 - i) * 120000,
        ),
      )
    })
    proposals.push(proposal)
  }
}

export function addHistoryExamples(proposals, userName, scenarios) {
  scenarios.forEach(({ steps }, i) => {
    const id = historySampleId(i)
    if (proposals.some((proposal) => proposal.id === id)) return
    const proposal = {
      id,
      scenario: i,
      editor: userName,
      manual: {},
      versions: [],
      chat: [],
      updated: Date.UTC(2026, 11, 16 - i, 1),
    }
    steps.slice(0, 3).forEach(([message, answer, changes], j) => {
      Object.assign(proposal, changes)
      proposal.chat.push(message, answer)
      proposal.versions.push(
        makeVersion(
          snapshot(proposal),
          'モック更新',
          proposal.chat.length,
          proposal.updated - (2 - j) * 300000,
        ),
      )
    })
    proposals.push(proposal)
  })
}
