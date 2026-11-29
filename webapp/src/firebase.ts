import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import config from '../firebase-config.json';

/** 본 참가, 테스트, 관리자의 로그인 상태가 서로 덮어쓰지 않도록 앱 인스턴스를 나눈다. */
export function connect(name: 'main' | 'test' | 'admin') {
  const app = initializeApp(config, name);
  return { auth: getAuth(app), db: getFirestore(app) };
}
export const ADMIN_EMAIL = `researcher@${config.projectId}.web.app`;
