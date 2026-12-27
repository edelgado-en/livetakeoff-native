import {
  createContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
} from "react";
import * as SecureStore from "../services/sessionStorage";
import { requestLogin, type ReactivationNotice } from "../services/loginService";
import { photoUploadQueue } from "../utils/photoUploadQueue";
import { request, ApiError } from '../services/httpService';

type User = Record<string, any>;
type LoginResult =
  | { kind: "authenticated"; user: User | null }
  | { kind: "reactivation"; notice: ReactivationNotice };

type AuthContextValue = {
  token: string | null;
  currentUser: User | null;
  authIsBootstrapping: boolean;
  setCurrentUser: (user: User | null) => void;
  login: (email: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  refreshCurrentUser: () => Promise<User | null>;
};

export const AuthContext = createContext<AuthContextValue>({
  token: null,
  currentUser: null,
  authIsBootstrapping: false,
  setCurrentUser: (_user: any) => {},
  login: async (_email: string, _password: string): Promise<LoginResult> => {
    return { kind: "authenticated", user: null };
  },
  logout: async () => {},
  refreshCurrentUser: async () => null,
});

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authIsBootstrapping, setAuthIsBootstrapping] = useState(true);
  const session = useRef(0);
  const userRequest = useRef(0);

  const fetchCurrentUser = useCallback(async (): Promise<User | null> => {
    const owner = session.current;
    const sequence = ++userRequest.current;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15_000);
    const assertActive = () => {
      if (session.current !== owner) throw new Error('Account changed');
    };
    try {
      const user = await request('/users/me', { signal: controller.signal, assertActive });
      assertActive();
      if (sequence === userRequest.current) setCurrentUser(user);
      return user;
    } catch (error) {
      if (session.current === owner && error instanceof ApiError && error.status === 401) {
        setCurrentUser(null);
        setToken(null);
      }
      throw error;
    } finally { clearTimeout(timeoutId); }
  }, []);

  useEffect(() => {
    const loadToken = async () => {
      try {
        const stored = await SecureStore.getItemAsync("accessToken");
        if (stored) {
          setToken(stored);
          await fetchCurrentUser();
        }
      } catch (err) {
        console.error("Error restoring session:", err);
      } finally {
        setAuthIsBootstrapping(false);
      }
    };
    loadToken();
  }, [fetchCurrentUser]);

  const login = async (email: string, password: string): Promise<LoginResult> => {
    const data = await requestLogin(email, password);
    // Inactive customers remain signed out until recovery and a new login.
    if (data.kind === "reactivation") return data;

    // Stop the previous account's work before replacing device credentials.
    session.current++;
    await photoUploadQueue.setOwner(null);
    await SecureStore.setItemAsync("accessToken", data.access);
    await SecureStore.setItemAsync("refreshToken", data.refresh);
    setToken(data.access);

    const user = await fetchCurrentUser();
    return { kind: "authenticated", user };
  };

  const logout = async () => {
    session.current++;
    await photoUploadQueue.setOwner(null);
    await SecureStore.deleteItemAsync("accessToken");
    await SecureStore.deleteItemAsync("refreshToken");
    setToken(null);
    setCurrentUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        token,
        currentUser,
        setCurrentUser,
        login,
        logout,
        authIsBootstrapping,
        refreshCurrentUser: fetchCurrentUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
