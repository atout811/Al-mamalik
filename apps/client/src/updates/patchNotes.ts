/**
 * Player-facing patch notes, newest first. Every deploy that changes something players can notice adds one
 * entry at the top with a new `id`: plain Egyptian Arabic, what changed for the player, no internal names.
 */
export type PatchNote = {
  /** Unique and never reused: each device remembers the last one it showed. */
  id: string;
  /** Cairo calendar date, YYYY-MM-DD. */
  date: string;
  title: string;
  items: string[];
};

export const PATCH_NOTES: readonly PatchNote[] = [
  {
    id: '2026-12-17-season-lengths-truce',
    date: '2026-12-17',
    title: 'مواسم 7 و14 و21 يوم',
    items: [
      'صاحب الغرفة بيختار مدة الموسم الجاي: 7 أيام أو 14 أو 21. الأيام حقيقية، والموسم بيخلص 10 بالليل في آخر يوم.',
      'اختيار السرعة اتشال. كل مدة ليها إيقاعها، وكل رقم ووقت مكتوب في الموسم هو الحقيقي من غير ما تقسمه على حاجة.',
      'في المواسم الجديدة مفيش معارك بين اللاعبين من 2 بالليل لـ 9 الصبح. الهجوم اللي هيوصل في الوقت ده معركته بتبدأ 9 الصبح، وباقي اللعب شغال عادي.',
      'المخزن بيشيل إنتاج 12 ساعة، وأي هجوم على لاعب بياخد 3 ساعات على الأقل، في كل المدد.',
      'في موسم الـ 7 أيام درع الغياب يوم واحد، والعهود 12 أو 24 أو 48 ساعة.',
    ],
  },
  {
    id: '2026-12-16-demolish-slot-producers',
    date: '2026-12-16',
    title: 'اهدم وابني من جديد',
    items: [
      'تقدر تهدم أي مبنى في خانات إقليمك (حصن، مخزن، ثكنة، برج) والخانة تفضى في ساعتها. الهدم مابيرجّعش التكلفة.',
      'مينفعش تهدم وفيه هجوم جاي على الإقليم.',
      'الخانة الفاضية بقت تاخد كمان مزرعة أو حطّاب أو محجر أو منجم حديد، بإنتاج موقع بنجمة واحدة.',
    ],
  },
  {
    id: '2026-12-15-market-text',
    date: '2026-12-15',
    title: 'كلام السوق بقى واضح',
    items: ['سعر الشراء والبيع في السوق بقى في سطر لوحده تحت اسم المورد، بدل ما كان داخل فيه.'],
  },
  {
    id: '2026-12-15-map-lighter',
    date: '2026-12-15',
    title: 'الخريطة بقت أخف على الموبايل',
    items: ['شاشة الموسم بقت بتاخد حوالي نص ذاكرة الرسم اللي كانت بتاخدها.', 'شكل اللعبة زي ما هو.'],
  },
  {
    id: '2026-12-15-map-open-freeze',
    date: '2026-12-15',
    title: 'اللعبة بقت تفتح من غير تهنيج',
    items: [
      'صلّحنا مشكلة كانت بتخلي الموبايل يهنّج أو الشاشة تسودّ وقت فتح الخريطة.',
      'شكل الأنهار والجبال زي ما هو.',
    ],
  },
  {
    id: '2026-12-15-rivers-mountains',
    date: '2026-12-15',
    title: 'شكل جديد للأنهار والجبال',
    items: [
      'إقليم النهر على الخريطة بقى فيه نهر بيتلوى والمية بتتحرك، وعليه كوبري أو معبر حجر مكان الطريق.',
      'لو النهر على الساحل بيصب في البحر، وأنهار الأقاليم اللي جنب بعض ممكن تتوصل.',
      'إقليم الجبل بقى أرض حجر رمادي وقمم حوالين الأطراف، وتعرفه من بعيد.',
      'الشكل بس اللي اتغير: الموارد والمعارك زي ما هي.',
    ],
  },
  {
    id: '2026-12-15-healer-marches',
    date: '2026-12-15',
    title: 'الحكيم بقى في قلب المعركة',
    items: [
      'في نظام المعارك الجديد: الحكيم بيمشي مع أقرب سيافة أو رماحة أو حشد من أول المعركة، بدل ما يستنى ورا.',
      'قوة العلاج ومداه وتكلفة الحكيم زي ما هم.',
    ],
  },
  {
    id: '2026-12-15-immediate-warning',
    date: '2026-12-15',
    title: 'إنذار الهجوم بقى فوري',
    items: [
      'أول ما حد يبعت هجوم على أرضك هيوصلك الإنذار فورًا، مش قبل ما يوصل بـ 3 ساعات بس.',
      'كده قدامك وقت المسير كله تحرّك جنودك وتظبط دفاعك.',
    ],
  },
  {
    id: '2026-12-15-capital-art',
    date: '2026-12-15',
    title: 'شكل جديد لمباني المملكة',
    items: [
      'هتلاقي على الخريطة قلعة ببرجين وبوابة خشب، وقبّة بلون مملكتك.',
      'بيت الإقليم والثكنة والحصن وبرج المراقبة والمخزن بقى لكل واحد فيهم شكل مميز على الخريطة.',
      'النخل ومواقع الموارد الـ 6 على الخريطة بقى ليهم شكل بكسل جديد وحركة هادية مع الهوا.',
    ],
  },
  {
    id: '2026-12-15-march-pace',
    date: '2026-12-15',
    title: 'الجيوش بقت أسرع وطريقها أوضح',
    items: [
      'كل المشاة والحكماء بقوا يمشوا بنفس السرعة: الرماحة أسرع بـ 11% والحكماء بـ 25%.',
      'المنجنيق بقى يمشي أسرع بـ 25%، ولسه أبطأ نوع في الجيش.',
      'كارت الهجوم بيوريك الطريق: كل إقليم هتعدّي عليه، أرضه إيه، وهياخد وقت قد إيه.',
      'لو المنجنيق مبطّأ جيشك، الكارت بيقولك هتوصل إمتى من غيره.',
      'وقت إنذار المدافع في الكارت بقى بالوقت الحقيقي حسب سرعة الموسم.',
    ],
  },
  {
    id: '2026-12-15-market-size',
    date: '2026-12-15',
    title: 'السوق بيساعد اللي ورا',
    items: [
      'سعر الشرا بقى حسب أراضيك: أرخص لحد 35% للي أراضيه أقل من المتوسط، وأغلى لحد 50% للي أراضيه أكتر.',
      'أسعار البيع زي ما هي للكل.',
    ],
  },
  {
    id: '2026-12-15-updates',
    date: '2026-12-15',
    title: 'اتفاقات أقوى وسوق أرخص',
    items: [
      'الاتفاق الواحد بقى يشيل كذا مورد مع بعض، وكل مورد بكميته.',
      'الشرا من السوق بقى أرخص، والبيع بيجيبلك دهب أكتر.',
      'تقدر تساعد حليفك في الدفاع، وتعملوا حملة هجوم مع بعض.',
      'شاشة «إيه الجديد» هتفتحلك مع كل تحديث، وهتلاقيها كمان في «المزيد».',
      'لو اللعبة عندك على إصدار قديم، هيطلعلك تنبيه فوق.',
    ],
  },
  {
    id: '2026-12-14',
    date: '2026-12-14',
    title: 'نظام معارك جديد',
    items: [
      'في الغرف الجديدة: حط كل فرقة في أي مكان على أرض الإقليم نفسها.',
      'لو عقدتوا عهد والجيوش في السكة، الجيوش بترجع من غير معركة.',
      'مفيش معركة على حد ماوصلوش إنذار: الجيش بيرجع بيته.',
      '«سجل الملوك» في الديوان بيحفظ حكاية كل موسم وألقابه.',
    ],
  },
  {
    id: '2026-12-12',
    date: '2026-12-12',
    title: 'السوق فتح',
    items: ['اشتري وبيع الأكل والخشب والحجر والحديد بالدهب.', 'مفيش إشعارات بتوصلك واللعبة مفتوحة قدامك.'],
  },
];

/**
 * What to open by itself at startup. `seen` is the id stored on this device (null: nothing stored yet).
 * Someone who never played gets nothing; a player from before this feature gets the newest entry only.
 */
export function unseenNotes(
  notes: readonly PatchNote[],
  seen: string | null,
  returning: boolean,
): readonly PatchNote[] {
  if (seen === null) return returning ? notes.slice(0, 1) : [];
  const at = notes.findIndex((n) => n.id === seen);
  return at < 0 ? notes.slice(0, 1) : notes.slice(0, at);
}

const SEEN_KEY = 'mamalik.notesSeen';

/** Reads what this device has not seen yet. Storage may be blocked (private mode): then nothing opens. */
export function readUnseenNotes(storage: () => Storage = () => localStorage): readonly PatchNote[] {
  try {
    const s = storage();
    const returning = Object.keys(s).some((k) => /^sb-.+-auth-token$/.test(k));
    return unseenNotes(PATCH_NOTES, s.getItem(SEEN_KEY), returning);
  } catch {
    return [];
  }
}

export function markNotesSeen(storage: () => Storage = () => localStorage): void {
  const newest = PATCH_NOTES[0];
  if (!newest) return;
  try {
    storage().setItem(SEEN_KEY, newest.id);
  } catch {
    // private mode: nothing to remember
  }
}
