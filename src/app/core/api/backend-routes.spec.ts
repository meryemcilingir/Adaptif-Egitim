import { isRealBackendRoute } from './backend-routes';

describe('isRealBackendRoute', () => {
  it('taşınmış uçları backend\'e yönlendirir', () => {
    expect(isRealBackendRoute('POST', '/api/auth/login')).toBe(true);
    expect(isRealBackendRoute('GET', '/api/courses')).toBe(true);
    expect(isRealBackendRoute('GET', '/api/courses/crs_001')).toBe(true);
    expect(isRealBackendRoute('POST', '/api/outcomes/out_001/transition')).toBe(true);
    expect(isRealBackendRoute('GET', '/api/outcomes/graph')).toBe(true);
  });

  it('sorgu dizesini yok sayar', () => {
    expect(isRealBackendRoute('GET', '/api/contents?page=1&filter.type=video')).toBe(true);
  });

  it('öğrenme uçlarını yönlendirir (aynı önek altındaki katalog uçlarıyla birlikte)', () => {
    expect(isRealBackendRoute('GET', '/api/contents/cnt_001/detail')).toBe(true);
    expect(isRealBackendRoute('PUT', '/api/contents/cnt_001/progress')).toBe(true);
    expect(isRealBackendRoute('POST', '/api/contents/bulk')).toBe(true);
    expect(isRealBackendRoute('GET', '/api/learning/path?courseId=crs_001')).toBe(true);
  });

  it('metot da eşleşmelidir', () => {
    expect(isRealBackendRoute('PATCH', '/api/courses/crs_001')).toBe(false);
  });

  it('soru bankası uçlarını yönlendirir', () => {
    expect(isRealBackendRoute('GET', '/api/questions?page=1')).toBe(true);
    expect(isRealBackendRoute('POST', '/api/questions/bulk')).toBe(true);
    expect(isRealBackendRoute('GET', '/api/questions/qst_001/versions/compare?from=1&to=2')).toBe(true);
    expect(isRealBackendRoute('POST', '/api/questions/qst_001/approve')).toBe(true);
  });

  it('blueprint ve sınav uçlarını yönlendirir', () => {
    expect(isRealBackendRoute('GET', '/api/blueprints?page=1')).toBe(true);
    expect(isRealBackendRoute('GET', '/api/exams/exm_001/detail')).toBe(true);
    expect(isRealBackendRoute('POST', '/api/exams/exm_001/auto-select')).toBe(true);
  });

  it('oturum ve değerlendirme uçlarını yönlendirir', () => {
    expect(isRealBackendRoute('POST', '/api/exams/exm_001/session')).toBe(true);
    expect(isRealBackendRoute('PUT', '/api/sessions/ses-abc/answers')).toBe(true);
    expect(isRealBackendRoute('GET', '/api/grading/queue?page=1')).toBe(true);
    expect(isRealBackendRoute('POST', '/api/attempts/att_001/release')).toBe(true);
  });

  it('analitik uçlarını yönlendirir', () => {
    expect(isRealBackendRoute('GET', '/api/analytics/dashboard')).toBe(true);
    expect(isRealBackendRoute('GET', '/api/analytics/students/usr_001?preset=last30')).toBe(true);
    expect(isRealBackendRoute('DELETE', '/api/analytics/saved-reports/rpt_001')).toBe(true);
  });

  it('taşınmamış modüller mock\'ta kalır', () => {
    expect(isRealBackendRoute('GET', '/api/admin/users')).toBe(false);
    expect(isRealBackendRoute('GET', '/api/notifications')).toBe(false);
  });
});
