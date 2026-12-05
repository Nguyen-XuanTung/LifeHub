export type IconCategoryKey =
  | 'study'
  | 'tech'
  | 'language'
  | 'work'
  | 'finance'
  | 'folder'
  | 'document'
  | 'image'
  | 'video'
  | 'audio'
  | 'science'
  | 'personal';

export interface IconCategoryInfo {
  key: IconCategoryKey;
  label: string;
}

export const ICON_CATEGORIES: IconCategoryInfo[] = [
  { key: 'study', label: 'Học tập' },
  { key: 'tech', label: 'Công nghệ' },
  { key: 'language', label: 'Ngoại ngữ' },
  { key: 'work', label: 'Công việc' },
  { key: 'finance', label: 'Tài chính' },
  { key: 'folder', label: 'Thư mục' },
  { key: 'document', label: 'Văn bản' },
  { key: 'image', label: 'Hình ảnh' },
  { key: 'video', label: 'Video' },
  { key: 'audio', label: 'Âm thanh' },
  { key: 'science', label: 'Khoa học' },
  { key: 'personal', label: 'Cá nhân' },
];

export interface IconCatalogEntry {
  name: string;
  labelVi: string;
  category: IconCategoryKey;
  keywords: string;
}

export const ICON_CATALOG: IconCatalogEntry[] = [
  // Học tập
  { name: 'BookOpen', labelVi: 'Sách mở', category: 'study', keywords: 'hoc tap giao trinh sach doc' },
  { name: 'GraduationCap', labelVi: 'Tốt nghiệp', category: 'study', keywords: 'dai hoc thi bang cap' },
  { name: 'Library', labelVi: 'Thư viện', category: 'study', keywords: 'thu vien tai lieu tham khao' },
  { name: 'Award', labelVi: 'Chứng chỉ', category: 'study', keywords: 'chung chi ielts diem cao' },
  { name: 'Lightbulb', labelVi: 'Ý tưởng', category: 'study', keywords: 'y tuong nghien cuu ghi nho' },
  { name: 'Target', labelVi: 'Mục tiêu', category: 'study', keywords: 'muc tieu ke hoach on thi' },
  // Công nghệ
  { name: 'Code2', labelVi: 'Mã nguồn', category: 'tech', keywords: 'lap trinh code github dev' },
  { name: 'Terminal', labelVi: 'Terminal', category: 'tech', keywords: 'lenh shell cli he thong' },
  { name: 'Cpu', labelVi: 'Vi xử lý', category: 'tech', keywords: 'ai machine learning phan cung' },
  { name: 'Network', labelVi: 'Hệ thống mạng', category: 'tech', keywords: 'systemlab phan tan server' },
  { name: 'Database', labelVi: 'Cơ sở dữ liệu', category: 'tech', keywords: 'sql d1 data storage' },
  { name: 'Globe', labelVi: 'Trang web', category: 'tech', keywords: 'web url link internet' },
  // Ngoại ngữ
  { name: 'Languages', labelVi: 'Ngôn ngữ', category: 'language', keywords: 'ngoai ngu ielts tiếng trung hanpath' },
  { name: 'MessageSquareText', labelVi: 'Hội thoại', category: 'language', keywords: 'giao tiep noi tu vung' },
  { name: 'BookMarked', labelVi: 'Từ vựng đánh dấu', category: 'language', keywords: 'tu vung ngu phap flashcard' },
  { name: 'Sparkles', labelVi: 'Luyện tập', category: 'language', keywords: 'on luyen nhanh goi y' },
  { name: 'Gamepad2', labelVi: 'Trò chơi học', category: 'language', keywords: 'lingowild game hoc tap' },
  // Công việc
  { name: 'Briefcase', labelVi: 'Công việc', category: 'work', keywords: 'du an van phong hop' },
  { name: 'CheckSquare', labelVi: 'Nhiệm vụ', category: 'work', keywords: 'task checklist cong viec' },
  { name: 'CalendarDays', labelVi: 'Lịch trình', category: 'work', keywords: 'lich hoc han chot deadline' },
  { name: 'Presentation', labelVi: 'Thuyết trình', category: 'work', keywords: 'slides bai giang trinh chieu' },
  { name: 'Kanban', labelVi: 'Bảng Kanban', category: 'work', keywords: 'du an quy trinh trang thai' },
  { name: 'Layers', labelVi: 'Lĩnh vực', category: 'work', keywords: 'linh vuc khu vuc phan nhom' },
  // Tài chính
  { name: 'Wallet', labelVi: 'Ví tiền', category: 'finance', keywords: 'tai chinh chi tieu ngan sach' },
  { name: 'Receipt', labelVi: 'Hóa đơn', category: 'finance', keywords: 'hoa don chung tu ke toan' },
  { name: 'PiggyBank', labelVi: 'Tiết kiệm', category: 'finance', keywords: 'tiet kiem dau tu' },
  { name: 'Landmark', labelVi: 'Ngân hàng', category: 'finance', keywords: 'ngan hang giao dich' },
  { name: 'BarChart3', labelVi: 'Biểu đồ tài chính', category: 'finance', keywords: 'thong ke bao cao bang tinh' },
  // Thư mục
  { name: 'Folder', labelVi: 'Thư mục', category: 'folder', keywords: 'thu muc bo suu tap folder' },
  { name: 'FolderOpen', labelVi: 'Thư mục Google Drive', category: 'folder', keywords: 'drive folder mo thu muc' },
  { name: 'FolderKanban', labelVi: 'Thư mục dự án', category: 'folder', keywords: 'du an nhom tai lieu' },
  { name: 'HardDrive', labelVi: 'Lưu trữ Drive', category: 'folder', keywords: 'google drive tep dam may' },
  { name: 'Cloud', labelVi: 'Đám mây OneDrive', category: 'folder', keywords: 'onedrive cloud drive' },
  { name: 'Archive', labelVi: 'Lưu trữ', category: 'folder', keywords: 'dropbox luu tru nen' },
  // Văn bản
  { name: 'FileText', labelVi: 'Văn bản', category: 'document', keywords: 'docs van ban tai lieu word' },
  { name: 'FileSpreadsheet', labelVi: 'Bảng và PDF', category: 'document', keywords: 'pdf excel sheets bang tinh' },
  { name: 'Table', labelVi: 'Bảng dữ liệu', category: 'document', keywords: 'sheets bang tinh du lieu' },
  { name: 'ClipboardList', labelVi: 'Biểu mẫu', category: 'document', keywords: 'forms bieu mau de thi khao sat' },
  { name: 'NotebookPen', labelVi: 'Sổ ghi chú', category: 'document', keywords: 'notion ghi chu note' },
  { name: 'Link2', labelVi: 'Đường dẫn', category: 'document', keywords: 'url link lien ket' },
  // Hình ảnh
  { name: 'Image', labelVi: 'Hình ảnh', category: 'image', keywords: 'anh so do diagram slide anh' },
  { name: 'Camera', labelVi: 'Ảnh chụp', category: 'image', keywords: 'chup bai giang tai lieu' },
  { name: 'Palette', labelVi: 'Thiết kế', category: 'image', keywords: 'thiet ke mau sac giao dien' },
  { name: 'PenTool', labelVi: 'Minh họa', category: 'image', keywords: 've so do tu duy' },
  // Video
  { name: 'Video', labelVi: 'Video bài giảng', category: 'video', keywords: 'video bai giang record' },
  { name: 'Film', labelVi: 'Tư liệu video', category: 'video', keywords: 'clip phim tai lieu' },
  { name: 'PlayCircle', labelVi: 'Xem bài giảng', category: 'video', keywords: 'youtube video hoc' },
  { name: 'MonitorPlay', labelVi: 'Màn hình trình chiếu', category: 'video', keywords: 'khoa hoc online video' },
  // Âm thanh
  { name: 'Headphones', labelVi: 'Luyện nghe', category: 'audio', keywords: 'listening ielts podcast audio' },
  { name: 'Mic', labelVi: 'Ghi âm và nói', category: 'audio', keywords: 'speaking ghi am phat am' },
  { name: 'Music', labelVi: 'Âm thanh', category: 'audio', keywords: 'nhac tap trung nhac nen' },
  { name: 'Volume2', labelVi: 'Nghe đọc', category: 'audio', keywords: 'audio phat am' },
  // Khoa học
  { name: 'Atom', labelVi: 'Khoa học tự nhiên', category: 'science', keywords: 'vat ly khoa hoc nghien cuu' },
  { name: 'FlaskConical', labelVi: 'Thí nghiệm', category: 'science', keywords: 'hoa hoc lab thuc hanh' },
  { name: 'Brain', labelVi: 'Trí tuệ nhân tạo', category: 'science', keywords: 'ai machine learning nao bo' },
  { name: 'Microscope', labelVi: 'Phân tích sâu', category: 'science', keywords: 'sinh hoc phan tich' },
  { name: 'Orbit', labelVi: 'Vũ trụ và quỹ đạo', category: 'science', keywords: 'vu tru tri thuc knowledgeverse kham pha hanh tinh' },
  { name: 'Compass', labelVi: 'Định hướng nghiên cứu', category: 'science', keywords: 'tham khao ban do' },
  // Cá nhân
  { name: 'User', labelVi: 'Cá nhân', category: 'personal', keywords: 'ho so ca nhan giay to' },
  { name: 'Heart', labelVi: 'Yêu thích và sức khỏe', category: 'personal', keywords: 'suc khoe yeu thich' },
  { name: 'Star', labelVi: 'Quan trọng', category: 'personal', keywords: 'sao uu tien danh dau' },
  { name: 'Bookmark', labelVi: 'Đánh dấu trang', category: 'personal', keywords: 'luu nhanh bookmark' },
  { name: 'Home', labelVi: 'Gia đình và nhà', category: 'personal', keywords: 'gia dinh ca nhan doi song' },
  { name: 'ShieldCheck', labelVi: 'Giấy tờ quan trọng', category: 'personal', keywords: 'bao mat giay to tuy than' },
];

export interface CuratedColorOption {
  hex: string;
  label: string;
}

export const CURATED_PICKER_COLORS: CuratedColorOption[] = [
  { hex: '#315C49', label: 'Xanh rừng' },
  { hex: '#0D6E6E', label: 'Xanh ngọc trầm' },
  { hex: '#2563EB', label: 'Xanh dương' },
  { hex: '#1E648C', label: 'Xanh biển' },
  { hex: '#1F7A4D', label: 'Xanh lá' },
  { hex: '#B45309', label: 'Hổ phách' },
  { hex: '#B43C32', label: 'Đỏ gạch' },
  { hex: '#9333EA', label: 'Tím' },
  { hex: '#BE185D', label: 'Hồng đậm' },
  { hex: '#374151', label: 'Xám than' },
  { hex: '#57534E', label: 'Nâu đá' },
  { hex: '#0F766E', label: 'Xanh lam ngọc' },
];

export function searchIconCatalog(
  query: string,
  category: IconCategoryKey | 'all' = 'all',
): IconCatalogEntry[] {
  const q = query.trim().toLowerCase();
  return ICON_CATALOG.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.labelVi.toLowerCase().includes(q) ||
      item.keywords.includes(q)
    );
  });
}
