import { Injectable } from '@leroidespoissons/yaffa/core';
import { Store, createAction, createReducer } from '@leroidespoissons/yaffa/store';
import type { UserSession } from '../shared/models';

export interface AuthState {
  user: UserSession | null;
}

export const loginUser = createAction<UserSession>('auth/login');
export const logoutUser = createAction('auth/logout');

const initialAuthState: AuthState = {
  user: {
    name: 'Ada Lovelace',
    role: 'admin',
    token: 'demo-jwt-token'
  }
};

const authReducer = createReducer(initialAuthState, on => {
  on(loginUser, (state, action) => ({ ...state, user: action.payload }));
  on(logoutUser, state => ({ ...state, user: null }));
});

@Injectable()
export class AuthStore extends Store<AuthState> {
  constructor() {
    super(authReducer, initialAuthState);
    this.enableLocalSync({
      key: 'taskflow-auth',
      storage: 'localStorage',
      syncOn: 'change'
    });
  }
}
