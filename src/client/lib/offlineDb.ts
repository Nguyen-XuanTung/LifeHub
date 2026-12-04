import Dexie, { type Table } from 'dexie';
import type {
  Application,
  ApplicationShortcut,
  Area,
  CalendarEvent,
  Category,
  DocumentAssociation,
  DocumentCollection,
  DocumentItem,
  FocusSession,
  Goal,
  Project,
  Reminder,
  SyncMutation,
  Task,
  UserSettings,
} from '@shared/domain/types';

export interface OutboxMutation extends SyncMutation {
  id?: number;
}

interface SnapshotMeta {
  key: string;
  value: string;
}

class LifeHubOfflineDb extends Dexie {
  categories!: Table<Category, string>;
  applications!: Table<Application, string>;
  shortcuts!: Table<ApplicationShortcut, string>;
  reminders!: Table<Reminder, string>;
  calendarEvents!: Table<CalendarEvent, string>;
  goals!: Table<Goal, string>;
  focusSessions!: Table<FocusSession, string>;
  areas!: Table<Area, string>;
  projects!: Table<Project, string>;
  tasks!: Table<Task, string>;
  documentCollections!: Table<DocumentCollection, string>;
  documents!: Table<DocumentItem, string>;
  documentAssociations!: Table<DocumentAssociation, string>;
  settings!: Table<UserSettings, string>;
  outbox!: Table<OutboxMutation, number>;
  meta!: Table<SnapshotMeta, string>;

  constructor() {
    super('lifehub_offline_v1');
    this.version(1).stores({
      categories: 'id, slug, sortOrder',
      applications: 'id, categoryId, sortOrder, isPinned, isArchived',
      shortcuts: 'id, appId, sortOrder',
      reminders: 'id, appId, status, nextRunUtc',
      calendarEvents: 'id, startUtc, status',
      goals: 'id, isActive',
      focusSessions: 'id, status, startedAt',
      settings: 'userId',
      outbox: '++id, mutationId, entityType, entityId',
      meta: 'key',
    });
    this.version(2).stores({
      categories: 'id, slug, sortOrder',
      applications: 'id, categoryId, sortOrder, isPinned, isArchived',
      shortcuts: 'id, appId, sortOrder',
      reminders: 'id, appId, status, nextRunUtc',
      calendarEvents: 'id, startUtc, status',
      goals: 'id, isActive',
      focusSessions: 'id, status, startedAt',
      areas: 'id, sortOrder, isArchived',
      projects: 'id, areaId, appId, status, sortOrder',
      tasks: 'id, projectId, areaId, appId, status, priority, dueDate, sortOrder',
      settings: 'userId',
      outbox: '++id, mutationId, entityType, entityId',
      meta: 'key',
    });
    this.version(3).stores({
      categories: 'id, slug, sortOrder',
      applications: 'id, categoryId, sortOrder, isPinned, isArchived',
      shortcuts: 'id, appId, sortOrder',
      reminders: 'id, appId, status, nextRunUtc',
      calendarEvents: 'id, startUtc, status',
      goals: 'id, isActive',
      focusSessions: 'id, status, startedAt',
      areas: 'id, sortOrder, isArchived',
      projects: 'id, areaId, appId, status, sortOrder',
      tasks: 'id, projectId, areaId, appId, status, priority, dueDate, sortOrder',
      documentCollections: 'id, parentId, sortOrder, deletedAt',
      documents: 'id, collectionId, normalizedUrl, docType, sortOrder, isPinned, isFavorite, isArchived, deletedAt',
      documentAssociations: 'id, documentId, entityType, entityId',
      settings: 'userId',
      outbox: '++id, mutationId, entityType, entityId',
      meta: 'key',
    });
  }
}

export const offlineDb = new LifeHubOfflineDb();

export async function saveOfflineSnapshot(snapshot: {
  categories: Category[];
  applications: Application[];
  shortcuts: ApplicationShortcut[];
  reminders: Reminder[];
  calendarEvents: CalendarEvent[];
  goals: Goal[];
  areas?: Area[];
  projects?: Project[];
  tasks?: Task[];
  documentCollections?: DocumentCollection[];
  documents?: DocumentItem[];
  documentAssociations?: DocumentAssociation[];
  settings: UserSettings;
}): Promise<void> {
  await offlineDb.transaction(
    'rw',
    [
      offlineDb.categories,
      offlineDb.applications,
      offlineDb.shortcuts,
      offlineDb.reminders,
      offlineDb.calendarEvents,
      offlineDb.goals,
      offlineDb.areas,
      offlineDb.projects,
      offlineDb.tasks,
      offlineDb.documentCollections,
      offlineDb.documents,
      offlineDb.documentAssociations,
      offlineDb.settings,
      offlineDb.meta,
    ],
    async () => {
      await Promise.all([
        offlineDb.categories.clear(),
        offlineDb.applications.clear(),
        offlineDb.shortcuts.clear(),
        offlineDb.reminders.clear(),
        offlineDb.calendarEvents.clear(),
        offlineDb.goals.clear(),
        offlineDb.areas.clear(),
        offlineDb.projects.clear(),
        offlineDb.tasks.clear(),
        offlineDb.documentCollections.clear(),
        offlineDb.documents.clear(),
        offlineDb.documentAssociations.clear(),
        offlineDb.settings.clear(),
      ]);

      if (snapshot.categories.length) await offlineDb.categories.bulkPut(snapshot.categories);
      if (snapshot.applications.length) await offlineDb.applications.bulkPut(snapshot.applications);
      if (snapshot.shortcuts.length) await offlineDb.shortcuts.bulkPut(snapshot.shortcuts);
      if (snapshot.reminders.length) await offlineDb.reminders.bulkPut(snapshot.reminders);
      if (snapshot.calendarEvents.length) await offlineDb.calendarEvents.bulkPut(snapshot.calendarEvents);
      if (snapshot.goals.length) await offlineDb.goals.bulkPut(snapshot.goals);
      if (snapshot.areas?.length) await offlineDb.areas.bulkPut(snapshot.areas);
      if (snapshot.projects?.length) await offlineDb.projects.bulkPut(snapshot.projects);
      if (snapshot.tasks?.length) await offlineDb.tasks.bulkPut(snapshot.tasks);
      if (snapshot.documentCollections?.length) {
        await offlineDb.documentCollections.bulkPut(snapshot.documentCollections);
      }
      if (snapshot.documents?.length) await offlineDb.documents.bulkPut(snapshot.documents);
      if (snapshot.documentAssociations?.length) {
        await offlineDb.documentAssociations.bulkPut(snapshot.documentAssociations);
      }
      await offlineDb.settings.put(snapshot.settings);
      await offlineDb.meta.put({ key: 'lastSyncedAt', value: new Date().toISOString() });
    },
  );
}

export async function loadOfflineSnapshot(): Promise<{
  categories: Category[];
  applications: Application[];
  shortcuts: ApplicationShortcut[];
  reminders: Reminder[];
  calendarEvents: CalendarEvent[];
  goals: Goal[];
  areas: Area[];
  projects: Project[];
  tasks: Task[];
  documentCollections: DocumentCollection[];
  documents: DocumentItem[];
  documentAssociations: DocumentAssociation[];
  settings: UserSettings | null;
  lastSyncedAt: string | null;
}> {
  const [
    categories,
    applications,
    shortcuts,
    reminders,
    calendarEvents,
    goals,
    areas,
    projects,
    tasks,
    documentCollections,
    documents,
    documentAssociations,
    settingsArr,
    meta,
  ] = await Promise.all([
    offlineDb.categories.orderBy('sortOrder').toArray(),
    offlineDb.applications.orderBy('sortOrder').toArray(),
    offlineDb.shortcuts.orderBy('sortOrder').toArray(),
    offlineDb.reminders.toArray(),
    offlineDb.calendarEvents.orderBy('startUtc').toArray(),
    offlineDb.goals.toArray(),
    offlineDb.areas.orderBy('sortOrder').toArray(),
    offlineDb.projects.orderBy('sortOrder').toArray(),
    offlineDb.tasks.orderBy('sortOrder').toArray(),
    offlineDb.documentCollections.orderBy('sortOrder').toArray(),
    offlineDb.documents.orderBy('sortOrder').toArray(),
    offlineDb.documentAssociations.toArray(),
    offlineDb.settings.toArray(),
    offlineDb.meta.get('lastSyncedAt'),
  ]);

  return {
    categories,
    applications,
    shortcuts,
    reminders,
    calendarEvents,
    goals,
    areas,
    projects,
    tasks,
    documentCollections,
    documents,
    documentAssociations,
    settings: settingsArr[0] ?? null,
    lastSyncedAt: meta?.value ?? null,
  };
}

export async function clearAllLocalData(): Promise<void> {
  await Promise.all([
    offlineDb.categories.clear(),
    offlineDb.applications.clear(),
    offlineDb.shortcuts.clear(),
    offlineDb.reminders.clear(),
    offlineDb.calendarEvents.clear(),
    offlineDb.goals.clear(),
    offlineDb.focusSessions.clear(),
    offlineDb.areas.clear(),
    offlineDb.projects.clear(),
    offlineDb.tasks.clear(),
    offlineDb.documentCollections.clear(),
    offlineDb.documents.clear(),
    offlineDb.documentAssociations.clear(),
    offlineDb.settings.clear(),
    offlineDb.outbox.clear(),
    offlineDb.meta.clear(),
  ]);
}
