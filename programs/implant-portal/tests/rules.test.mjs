// Security rules tests – run with:  npm test   (inside tests/)
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, addDoc, Timestamp, serverTimestamp } from 'firebase/firestore';
import { ref, uploadString, getBytes } from 'firebase/storage';

let env;
const future = () => Timestamp.fromMillis(Date.now() + 86400000);

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-implant',
    firestore: { rules: readFileSync('../firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync('../storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 }
  });
});
after(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins/dudu'), {});
    await setDoc(doc(db, 'users/dudu'), { role: 'admin', clinicId: null, displayName: 'Dudu' });
    await setDoc(doc(db, 'clinics/A'), { name: 'Clinic A' });
    await setDoc(doc(db, 'clinics/B'), { name: 'Clinic B' });
    await setDoc(doc(db, 'users/a1'), { role: 'clinicManager', clinicId: 'A', displayName: 'A manager' });
    await setDoc(doc(db, 'users/a2'), { role: 'clinicUser', clinicId: 'A', displayName: 'A user' });
    await setDoc(doc(db, 'users/b1'), { role: 'clinicUser', clinicId: 'B', displayName: 'B user' });
    await setDoc(doc(db, 'users/gone'), { role: 'clinicUser', clinicId: 'A', displayName: 'Disabled', disabled: true });
    await setDoc(doc(db, 'invites/invA'), { clinicId: 'A', clinicName: 'Clinic A', role: 'clinicUser', active: true, expiresAt: future(), createdBy: 'a1' });
    await setDoc(doc(db, 'invites/old'), { clinicId: 'A', clinicName: 'Clinic A', role: 'clinicUser', active: true, expiresAt: Timestamp.fromMillis(Date.now() - 1000), createdBy: 'a1' });
    await setDoc(doc(db, 'cases/c1'), { clinicId: 'A', clinicName: 'Clinic A', patientFirstName: 'Moshe', patientLastName: 'Cohen', jaw: 'upper', status: 'plan_ready', createdBy: 'a2' });
    await setDoc(doc(db, 'cases/c1/files/f1'), { kind: 'upload', uploadedBy: 'a2', status: 'done' });
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const newCase = (clinicId, by) => ({ clinicId, clinicName: 'x', patientFirstName: 'Dana', patientLastName: 'Levi', jaw: 'lower', sites: [36], status: 'new', createdBy: by });

test('clinic member reads own clinic case; other clinic and anonymous cannot', async () => {
  await assertSucceeds(getDoc(doc(as('a2'), 'cases/c1')));
  await assertFails(getDoc(doc(as('b1'), 'cases/c1')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'cases/c1')));
  await assertFails(getDoc(doc(as('gone'), 'cases/c1')));
  await assertSucceeds(getDoc(doc(as('dudu'), 'cases/c1')));
});

test('lists are limited to own clinic', async () => {
  await assertSucceeds(getDocs(query(collection(as('a2'), 'cases'), where('clinicId', '==', 'A'))));
  await assertFails(getDocs(query(collection(as('b1'), 'cases'), where('clinicId', '==', 'A'))));
  await assertFails(getDocs(collection(as('a2'), 'cases')));
  await assertSucceeds(getDocs(collection(as('dudu'), 'cases')));
});

test('case creation only for own clinic with status new', async () => {
  await assertSucceeds(addDoc(collection(as('a2'), 'cases'), newCase('A', 'a2')));
  await assertFails(addDoc(collection(as('a2'), 'cases'), newCase('B', 'a2')));
  await assertFails(addDoc(collection(as('a2'), 'cases'), { ...newCase('A', 'a2'), status: 'approved' }));
  await assertFails(addDoc(collection(as('stranger'), 'cases'), newCase('A', 'stranger')));
});

test('clinic status moves are restricted', async () => {
  await assertSucceeds(updateDoc(doc(as('a2'), 'cases/c1'), { status: 'approved' }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'cases/c1'), { status: 'received' }));
  await assertFails(updateDoc(doc(as('a2'), 'cases/c1'), { status: 'plan_ready' }));
  await assertFails(updateDoc(doc(as('a2'), 'cases/c1'), { clinicId: 'B' }));
  await assertSucceeds(updateDoc(doc(as('dudu'), 'cases/c1'), { status: 'in_planning' }));
});

test('joining requires a valid invite with matching clinic and role', async () => {
  const j = (inv, clinicId = 'A', role = 'clinicUser') => ({ role, clinicId, displayName: 'New person', email: null, phone: null, inviteId: inv, createdAt: serverTimestamp() });
  await assertSucceeds(setDoc(doc(as('n1'), 'users/n1'), j('invA')));
  await assertFails(setDoc(doc(as('n2'), 'users/n2'), j('invA', 'B')));
  await assertFails(setDoc(doc(as('n3'), 'users/n3'), j('invA', 'A', 'clinicManager')));
  await assertFails(setDoc(doc(as('n4'), 'users/n4'), j('old')));
  await assertFails(setDoc(doc(as('n5'), 'users/n5'), { ...j('invA'), role: 'admin' }));
  await assertFails(setDoc(doc(as('n6'), 'users/n7'), j('invA')));
});

test('users cannot promote themselves or change clinic', async () => {
  await assertSucceeds(updateDoc(doc(as('a2'), 'users/a2'), { displayName: 'New name' }));
  await assertFails(updateDoc(doc(as('a2'), 'users/a2'), { role: 'clinicManager' }));
  await assertFails(updateDoc(doc(as('a2'), 'users/a2'), { clinicId: 'B' }));
  await assertFails(setDoc(doc(as('a2'), 'admins/a2'), {}));
});

test('managers invite only staff of their own clinic', async () => {
  const inv = (clinicId, role, by) => ({ clinicId, clinicName: 'x', role, active: true, expiresAt: future(), createdBy: by });
  await assertSucceeds(addDoc(collection(as('a1'), 'invites'), inv('A', 'clinicUser', 'a1')));
  await assertFails(addDoc(collection(as('a1'), 'invites'), inv('A', 'clinicManager', 'a1')));
  await assertFails(addDoc(collection(as('a1'), 'invites'), inv('B', 'clinicUser', 'a1')));
  await assertFails(addDoc(collection(as('a2'), 'invites'), inv('A', 'clinicUser', 'a2')));
  await assertSucceeds(addDoc(collection(as('dudu'), 'invites'), inv('B', 'clinicManager', 'dudu')));
});

test('messages: clinic cannot impersonate admin or send plans', async () => {
  const m = (uid, isAdmin, type = 'message') => ({ type, text: 'hi', attachments: [], authorUid: uid, authorName: 'x', authorIsAdmin: isAdmin, createdAt: serverTimestamp() });
  await assertSucceeds(addDoc(collection(as('a2'), 'cases/c1/messages'), m('a2', false)));
  await assertFails(addDoc(collection(as('a2'), 'cases/c1/messages'), m('a2', true)));
  await assertFails(addDoc(collection(as('a2'), 'cases/c1/messages'), m('a2', false, 'plan')));
  await assertFails(addDoc(collection(as('b1'), 'cases/c1/messages'), m('b1', false)));
  await assertSucceeds(addDoc(collection(as('dudu'), 'cases/c1/messages'), m('dudu', true, 'plan')));
  await assertFails(getDocs(collection(as('b1'), 'cases/c1/messages')));
});

test('audit log is append-only and admin-readable', async () => {
  await assertSucceeds(addDoc(collection(as('a2'), 'audit'), { uid: 'a2', action: 'view', caseId: 'c1', at: serverTimestamp() }));
  await assertFails(addDoc(collection(as('a2'), 'audit'), { uid: 'dudu', action: 'view', caseId: 'c1', at: serverTimestamp() }));
  await assertFails(getDocs(collection(as('a2'), 'audit')));
  await assertSucceeds(getDocs(collection(as('dudu'), 'audit')));
});

test('storage: only the case clinic and admin can upload/read files', async () => {
  const st = (uid) => env.authenticatedContext(uid).storage();
  await assertSucceeds(uploadString(ref(st('a2'), 'cases/c1/f1/f1.txt'), 'scan'));
  await assertSucceeds(getBytes(ref(st('a2'), 'cases/c1/f1/f1.txt')));
  await assertSucceeds(getBytes(ref(st('dudu'), 'cases/c1/f1/f1.txt')));
  await assertFails(getBytes(ref(st('b1'), 'cases/c1/f1/f1.txt')));
  await assertFails(uploadString(ref(st('b1'), 'cases/c1/f2/f2.txt'), 'x'));
  await assertFails(uploadString(ref(st('a2'), 'other/x.txt'), 'x'));
});
