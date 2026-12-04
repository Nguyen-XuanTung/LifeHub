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

export interface StarterAreaTemplate {
  key: string;
  name: string;
  description: string;
  color: string;
}

export interface StarterProjectTemplate {
  key: string;
  areaKey: string;
  appKey: string | null;
  name: string;
  description: string;
  color: string;
}

/**
 * Editable onboarding catalog derived strictly from verified repositories and live URLs.
 * IELTSPathway URL remains null until Render Free + Turso Free are configured.
 */
export const STARTER_APP_CATALOG: readonly StarterAppTemplate[] = [
  {
    key: 'hanpath',
    name: 'HanPath',
    description: 'Học tiếng Trung theo chuẩn HSK 3.0 với chữ Hán, ngữ pháp, luyện nghe và ôn tập FSRS.',
    categoryName: 'Học tập',
    url: 'https://hanpath.hanpath.workers.dev/',
    repoUrl: 'https://github.com/Nguyen-XuanTung/HanPath',
    iconValue: 'Languages',
    color: '#8E4B3A',
    tags: ['tieng-trung', 'hsk'],
    devBranch: 'main',
    devProvider: 'Cloudflare Workers Free',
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
    url: 'https://nguyen-xuantung.github.io/SystemLab/',
    repoUrl: 'https://github.com/Nguyen-XuanTung/SystemLab',
    iconValue: 'Network',
    color: '#3B5768',
    tags: ['system-design', 'distributed'],
    devBranch: 'main',
    devProvider: 'GitHub Pages',
    shortcuts: [{ label: 'Workspace', pathOrUrl: '/' }],
  },
  {
    key: 'learnaiwithtung',
    name: 'Học AI with Tùng',
    description: 'Tự học Foundations, Machine Learning, Deep Learning, CV và NLP kèm công thức KaTeX và code Python.',
    categoryName: 'Học tập',
    url: 'https://nguyen-xuantung.github.io/LearnAIWithTung/',
    repoUrl: 'https://github.com/Nguyen-XuanTung/LearnAIWithTung',
    iconValue: 'Brain',
    color: '#3D5A80',
    tags: ['ai', 'machine-learning'],
    devBranch: 'main',
    devProvider: 'GitHub Pages',
    shortcuts: [
      { label: 'Trang chủ', pathOrUrl: '/#/' },
      { label: 'Tìm kiếm', pathOrUrl: '/#/search' },
      { label: 'Đánh giá', pathOrUrl: '/#/assessments' },
      { label: 'Ôn tập', pathOrUrl: '/#/review' },
      { label: 'Công thức', pathOrUrl: '/#/formulas' },
      { label: 'Thuật toán', pathOrUrl: '/#/algorithms' },
    ],
  },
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
    devProvider: 'Render Free / Turso Free (chưa cấu hình)',
    shortcuts: [
      { label: 'Trang chủ', pathOrUrl: '/' },
      { label: 'Writing Task 1', pathOrUrl: '/writing/task-1' },
      { label: 'Writing Task 2', pathOrUrl: '/writing/task-2' },
      { label: 'Reading', pathOrUrl: '/reading' },
      { label: 'Speaking Studio', pathOrUrl: '/speaking/studio' },
      { label: 'Flashcards', pathOrUrl: '/flashcards' },
    ],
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

export const STARTER_AREA_TEMPLATES: readonly StarterAreaTemplate[] = [
  { key: 'ngoai-ngu', name: 'Ngoại ngữ', description: 'Tiếng Anh IELTS và tiếng Trung HSK.', color: '#315C49' },
  { key: 'lap-trinh', name: 'Lập trình và Hệ thống', description: 'Kỹ thuật phần mềm và thiết kế hệ thống.', color: '#3B5768' },
  { key: 'nghien-cuu', name: 'Trí tuệ nhân tạo', description: 'Toán học, Machine Learning và Deep Learning.', color: '#3D5A80' },
  { key: 'ca-nhan', name: 'Cá nhân và Đại học', description: 'Môn học trên lớp, lịch thi và việc hằng ngày.', color: '#6E5A3E' },
];

export const STARTER_PROJECT_TEMPLATES: readonly StarterProjectTemplate[] = [
  {
    key: 'proj-ielts',
    areaKey: 'ngoai-ngu',
    appKey: 'ieltspathway',
    name: 'IELTS 7.5+',
    description: 'Luyện 4 kỹ năng và rà soát lỗi sai định kỳ.',
    color: '#315C49',
  },
  {
    key: 'proj-hsk',
    areaKey: 'ngoai-ngu',
    appKey: 'hanpath',
    name: 'HSK 3.0',
    description: 'Từ vựng, chữ Hán và bài đọc hằng ngày.',
    color: '#8E4B3A',
  },
  {
    key: 'proj-ml',
    areaKey: 'nghien-cuu',
    appKey: 'learnaiwithtung',
    name: 'Machine Learning',
    description: 'Hoàn thành bài giảng, notebook và bài kiểm tra.',
    color: '#3D5A80',
  },
];
