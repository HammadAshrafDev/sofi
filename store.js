// Sign-in and storage, in Firebase. Everything is under users/<your id>/sofi, which only your own account may read (firestore.rules).
// Each part is one document: {json, rev}. rev goes up by one with every write.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';
import { getFirestore, doc, onSnapshot, runTransaction } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js';

export async function open() {
  const app = initializeApp({"apiKey": "AIzaSyBe6TANHpGwH9gIQxT0CDf3ibIDOImOvR4", "authDomain": "sofi-96f09.firebaseapp.com", "projectId": "sofi-96f09", "appId": "1:774946834282:web:f8d0cd6bf0758173f30713"});
  const auth = getAuth(app), db = getFirestore(app);
  const at = part => doc(db, 'users', auth.currentUser.uid, 'sofi', part);
  const read = snap => snap.exists() ? { rev: snap.data().rev, value: JSON.parse(snap.data().json) } : { rev: 0, value: null };
  return {
    onUser: tell => onAuthStateChanged(auth, tell),
    signIn: () => signInWithPopup(auth, new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' })),
    signOut: () => signOut(auth),
    watch: (part, tell, fail) => onSnapshot(at(part), snap => tell(read(snap)), fail),
    // Reads the newest copy, changes it and writes it back, or starts over if someone else wrote in between.
    update: (part, change) => runTransaction(db, async tx => {
      const now = read(await tx.get(at(part))), value = change(now.value), rev = now.rev + 1;
      tx.set(at(part), { json: JSON.stringify(value), rev });
      return { rev, value };
    }),
  };
}
