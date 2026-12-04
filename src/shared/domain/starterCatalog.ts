export interface StarterShortcutTemplate {
  label: string;
  pathOrUrl: string;
}

export interface StarterAppTemplate {
  key: string;
  name: string;
  description: string;
  categoryName: string;
  url: string | null;
  repoUrl: string;
  iconValue: string;
  color: string;
  tags: string[];
  devBranch: string;
  devProvider: string;
  shortcuts: StarterShortcutTemplate[];
}

export interface StarterReminderTemplate {
  key: string;
  appKey: string | null;
  title: string;
  body: string;
  scheduleKind: 'daily' | 'weekly';
  localTime: string;
  weekdays: number[];
}

/**
 * Editable onboarding catalog derived strictly from verified repository metadata.
 * URLs not confirmed live remain null so the user can configure them explicitly.
 */
export const STARTER_APP_CATALOG: readonly StarterAppTemplate[] = [
  {
    key: 'ieltspathway',
    name: 'IELTSPathway',
    description: 'Luyện thi IELTS Academic các kỹ năng Writing, Reading, Speaking và ôn tập lỗi sai.',
    categoryName: 'Học tập',
    url: null,
    repoUrl: 'https://github.com/Nguyen-XuanTung/IELTSPathway',
    iconValue: 'BookOpen',
    color: '#315C49',
    tags: ['ielts', 'tieng-anh'],
    devBranch: 'main',
    devProvider: 'Render / Turso',
    shortcuts: [
      { label: 'Trang chủ', pathOrUrl: '/' },
      { label: 'Writing Task 1', pathOrUrl: '/writing/task-1' },
      { label: 'Writing Task 2', pathOrUrl: '/writing/task-2' },
      { label: 'Reading', pathOrUrl: '/reading' },
      { label: 'Speaking Studio', pathOrUrl: '/speaking/studio' },
      { label: 'Flashcards', pathOrUrl: '/flashcards' },
    ],
  },
  {
    key: 'hanpath',
    name: 'HanPath',
    description: 'Học tiếng Trung theo chuẩn HSK 3.0 với chữ Hán, ngữ pháp, luyện nghe và ôn tập FSRS.',
    categoryName: 'Học tập',
    url: null,
    repoUrl: 'https://github.com/Nguyen-XuanTung/HanPath',
    iconValue: 'Languages',
    color: '#8E4B3A',
    tags: ['tieng-trung', 'hsk'],
    devBranch: 'main',
    devProvider: 'Cloudflare Workers',
    shortcuts: [
      { label: 'Trang chủ', pathOrUrl: '/' },
      { label: 'Daily Chinese', pathOrUrl: '/study-plan?mode=daily' },
      { label: 'Ôn tập', pathOrUrl: '/review' },
      { label: 'Từ vựng', pathOrUrl: '/vocabulary' },
      { label: 'Ngữ pháp', pathOrUrl: '/grammar' },
      { label: 'Luyện nghe', pathOrUrl: '/listening' },
    ],
  },
  {
    key: 'lingowild',
    name: 'LingoWild',
    description: 'Trò chơi nhập vai 2D kết hợp tiếp thu tiếng Anh và tiếng Trung giản thể.',
    categoryName: 'Trò chơi học tập',
    url: 'https://nguyen-xuantung.github.io/Pokemon/',
    repoUrl: 'https://github.com/Nguyen-XuanTung/Pokemon',
    iconValue: 'Gamepad2',
    color: '#4E6B52',
    tags: ['game', 'ngoai-ngu'],
    devBranch: 'develop/lingowild',
    devProvider: 'GitHub Pages',
    shortcuts: [{ label: 'Chơi ngay', pathOrUrl: '/' }],
  },
  {
    key: 'systemlab',
    name: 'SystemLab',
    description: 'Mô phỏng hệ thống phân tán và thực hành kiến trúc hệ thống bằng sự kiện rời rạc.',
    categoryName: 'Kỹ thuật',
    url: null,
    repoUrl: 'https://github.com/Nguyen-XuanTung/SystemLab',
    iconValue: 'Network',
    color: '#3B5768',
    tags: ['system-design', 'distributed'],
    devBranch: 'main',
    devProvider: 'Local / GitHub',
    shortcuts: [{ label: 'Workspace', pathOrUrl: '/' }],
  },
];

export const STARTER_REMINDER_TEMPLATES: readonly StarterReminderTemplate[] = [
  {
    key: 'hanpath-morning',
    appKey: 'hanpath',
    title: 'Ôn tiếng Trung buổi sáng',
    body: 'Hoàn thành phiên ôn từ vựng và chữ Hán hôm nay.',
    scheduleKind: 'daily',
    localTime: '07:00',
    weekdays: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    key: 'ielts-reading',
    appKey: 'ieltspathway',
    title: 'Luyện IELTS Reading',
    body: 'Đọc một bài Academic Reading và ghi chú từ khóa.',
    scheduleKind: 'daily',
    localTime: '12:30',
    weekdays: [1, 2, 3, 4, 5],
  },
  {
    key: 'ielts-writing',
    appKey: 'ieltspathway',
    title: 'Luyện IELTS Writing',
    body: 'Viết và rà soát cấu trúc câu trong phòng luyện tập.',
    scheduleKind: 'daily',
    localTime: '19:30',
    weekdays: [1, 3, 5],
  },
  {
    key: 'lingowild-evening',
    appKey: 'lingowild',
    title: 'Chơi LingoWild ôn ngoại ngữ',
    body: 'Khám phá bản đồ và luyện từ vựng qua hội thoại.',
    scheduleKind: 'daily',
    localTime: '21:00',
    weekdays: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    key: 'weekly-review',
    appKey: null,
    title: 'Tổng kết tuần',
    body: 'Xem lại tiến độ mục tiêu và cập nhật lịch cho tuần mới.',
    scheduleKind: 'weekly',
    localTime: '20:00',
    weekdays: [0],
  },
];
