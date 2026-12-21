'use strict';

// Only bind application markup, before user-created rows are inserted.
const japanese = {
  'Repeat':'繰り返し','Repeat time':'繰り返し時刻','Settings':'設定','Views':'画面',
  'Bubble':'バブル','List':'リスト','Calendar':'カレンダー','Task bubbles':'タスクのバブル',
  'Edit Tasks':'タスクの編集','Edit Bubble tasks':'バブルのタスクを編集','New Bottle':'ボトルを追加',
  'Tasks':'タスク','Tap an item to edit':'タップして編集','Select tasks':'タスクを選択',
  'Edit items':'項目を編集','Select All':'すべて選択','Done':'完了','Bottles':'ボトル',
  'Previous month':'前の月','Next month':'次の月','Sun':'日','Mon':'月','Tue':'火','Wed':'水','Thu':'木','Fri':'金','Sat':'土',
  'Completed':'完了済み','Undo':'元に戻す','Add a task':'タスクを追加','Add task':'タスクを追加',
  '＋ Add a task':'＋ タスクを追加','＋ Add task':'＋ タスクを追加',
  'Selected tasks':'選択したタスク','Complete':'完了','Move':'移動','Delete':'削除','Close':'閉じる',
  'Dark mode':'ダークモード','Language':'言語','Celebration effects':'達成時の演出',
  'Bubble speed':'バブルの速度','Still':'動かない','Slow':'遅い','Normal':'普通','Fast':'速い',
  'Bubble size':'バブルの大きさ','By priority':'優先度に応じる','Equal':'すべて同じ',
  'Bubble color':'バブルの色','Multicolor':'複数色','Single color':'単色',
  'Could not save settings.':'設定を保存できませんでした。',
  'Show a badge on the app icon?':'アプリアイコンに件数を表示しますか？',
  'Allow notifications to show the number of tasks in Bubble. Tasks in bottles are excluded. No notifications will be sent.':'通知を許可すると、ボトル内を除くバブルのタスク数を表示できます。通知は送信されません。',
  'No thanks':'今はしない','Enable':'有効にする','Name':'名前','Bottle':'ボトル','Color':'色',
  'Delete bottle':'ボトルを削除','Save':'保存','Keep Tasks':'タスクを残す','Delete All':'すべて削除',
  'Edit Task':'タスクを編集','Memo':'メモ','Due date':'期限','None':'なし','Clear due date':'期限を解除',
  '7 days':'7日','Remind':'リマインド','On the day':'当日','1 day before':'1日前','3 days before':'3日前',
  '7 days before':'7日前','14 days before':'14日前','30 days before':'30日前','Delete task':'タスクを削除',
  'Restore':'未完了に戻す','Daily':'毎日','Custom':'日数指定','day interval':'日ごと','Repeat interval in days':'繰り返し日数','Next repeat':'次回の繰り返し','Save changes?':'変更内容を保存しますか？',"Don't Save":'保存しない','Cancel':'キャンセル','Task name':'タスク名','Task details':'タスクの詳細',
  'Delete Bottle':'ボトルを削除','Edit Bottle':'ボトルを編集','Edit bottle':'ボトルを編集',
  'Blue gray':'ブルーグレー','Pink':'ピンク','Orange':'オレンジ','Green':'緑','Light blue':'水色','Purple':'紫',
  'Add Task':'タスクを追加','Edit History':'履歴を編集','Edit Completed Task':'完了済みタスクを編集',
  'Delete this task from the selected day?':'選択した日の履歴からこのタスクを削除しますか？',
  'Delete this task from Completed and Calendar?':'完了済みとカレンダーからこのタスクを削除しますか？',
  'Could not save changes. Please try again.':'変更を保存できませんでした。もう一度お試しください。',
  'Could not undo this change. Please try again.':'元に戻せませんでした。もう一度お試しください。',
  'Done editing':'編集を終了','Deselect All':'選択を解除','Move to':'移動先','Repeat ON':'繰り返しオン',
  'Repeat OFF':'繰り返しオフ','Delete Tasks':'タスクを削除','Delete the selected task?':'選択したタスクを削除しますか？',
  'Long press to edit or swipe left to delete':'長押しで編集、左スワイプで削除',
  'Edit bottle: ':'ボトルを編集：','Reorder bottle: ':'ボトルの並べ替え：','Reorder ':'並べ替え：',
  'Delete all completed tasks':'完了済みをすべて削除','Restore all completed tasks':'完了済みをすべて未完了に戻す',
  'Edit task: ':'タスクを編集：','Reorder':'並べ替え','Back to Bubble':'バブルに戻る',
  'All clear':'すべて完了','Congratulations!':'おめでとう！','History unavailable':'履歴を読み込めません',
  'No completed tasks':'完了したタスクはありません','No records':'記録はありません',
  'Edit completed task: ':'完了済みタスクを編集：',
};

const isJapanese = () => document.documentElement.lang === 'ja';
const tr = key => isJapanese() && Object.hasOwn(japanese, key) ? japanese[key] : key;
function bindLabels(container) {
  const bindings = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const original = node.data, key = original.trim();
    if (Object.hasOwn(japanese, key)) bindings.push(() => node.data = original.replace(key, tr(key)));
  }
  for (const el of container.querySelectorAll('[aria-label],[placeholder]')) {
    for (const attribute of ['aria-label','placeholder']) {
      const key = el.getAttribute(attribute);
      if (Object.hasOwn(japanese, key)) bindings.push(() => el.setAttribute(attribute, tr(key)));
    }
  }
  return () => bindings.forEach(update => update());
}

const dateFormats = new Map();
function uiDate(date, format) {
  const locale = isJapanese() ? 'ja-JP' : 'en-US';
  const key = locale + format;
  if (!dateFormats.has(key)) {
    const options = {
      month:{year:'numeric',month:'long'}, full:{dateStyle:'long'},
      short:{month:'short',day:'numeric'}, detail:{year:'numeric',month:'short',day:'numeric'},
    };
    dateFormats.set(key, new Intl.DateTimeFormat(locale, options[format]));
  }
  return dateFormats.get(key).format(date);
}
