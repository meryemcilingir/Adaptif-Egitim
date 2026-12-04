import { ROLE_PERMISSIONS, permissionsFromDefinitions, widestScope } from './permissions.js';
import { createCaller } from './caller.js';
import { isWithinScope } from './scope.js';

describe('permissionsFromDefinitions', () => {
  it('tanım yoksa varsayılan matrise düşer', () => {
    expect(permissionsFromDefinitions(['STUDENT'], [])).toEqual(ROLE_PERMISSIONS.STUDENT);
  });

  it('arşivlenmiş tanımı yok sayar', () => {
    const archived = { key: 'STUDENT', permissions: ['course:read'], archivedAt: new Date() };
    expect(permissionsFromDefinitions(['STUDENT'], [archived])).toEqual(ROLE_PERMISSIONS.STUDENT);
  });

  it('tanımdaki bilinmeyen izinleri ayıklar', () => {
    const definition = { key: 'OBSERVER', permissions: ['course:read', 'hack:all'], archivedAt: null };
    expect(permissionsFromDefinitions(['OBSERVER'], [definition])).toEqual(['course:read']);
  });
});

describe('widestScope', () => {
  it('en geniş kapsamı seçer', () => {
    expect(widestScope(['STUDENT', 'INSTRUCTOR'])).toBe('course');
    expect(widestScope(['OBSERVER', 'PLATFORM_ADMIN'])).toBe('global');
  });
});

describe('isWithinScope', () => {
  const base = { userId: 'usr_1', permissions: [], cohortIds: ['coh_1'], courseIds: ['crs_1'], programId: null };

  it('eğitmen yalnızca kendi derslerini ve kendi kayıtlarını görür', () => {
    const instructor = createCaller({ ...base, role: 'INSTRUCTOR' });
    expect(isWithinScope(instructor, { courseId: 'crs_1' })).toBe(true);
    expect(isWithinScope(instructor, { courseId: 'crs_2' })).toBe(false);
    expect(isWithinScope(instructor, { courseId: 'crs_2', ownerId: 'usr_1' })).toBe(true);
  });

  it('gözlemci yalnızca yetkili olduğu cohortu görür', () => {
    const observer = createCaller({ ...base, role: 'OBSERVER' });
    expect(isWithinScope(observer, { cohortIds: ['coh_2', 'coh_1'] })).toBe(true);
    expect(isWithinScope(observer, { cohortId: 'coh_2' })).toBe(false);
  });

  it('öğrenci başkasının kaydını göremez', () => {
    const student = createCaller({ ...base, role: 'STUDENT' });
    expect(isWithinScope(student, { ownerId: 'usr_1' })).toBe(true);
    expect(isWithinScope(student, { ownerId: 'usr_2' })).toBe(false);
  });
});
