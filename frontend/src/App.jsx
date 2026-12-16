import { Component } from 'react';
import { API_BASE, parseJsonSafe, safeStorage } from './api.js';
import NotesManager from './components/NotesManager.jsx';
import StudyAssistant from './components/StudyAssistant.jsx';

function loadSavedUser() {
  try {
    const savedUser = safeStorage.getItem('user');
    return savedUser ? JSON.parse(savedUser) : null;
  } catch {
    safeStorage.removeItem('user');
    return null;
  }
}

class App extends Component {
  constructor(props) {
    super(props);
    const savedToken = safeStorage.getItem('token') || '';

    this.state = {
      token: savedToken,
      user: loadSavedUser(),

      authMode: 'login', // 'login' | 'register'
      name: '',
      email: '',
      password: '',
      authLoading: false,
      authError: '',

      activeTab: 'notes', // 'notes' | 'assistant'
      subjects: [],
      subjectsLoading: false,
      selectedSubjectId: '',
      newSubjectTitle: '',
      creatingSubject: false,
      subjectError: ''
    };
  }

  componentDidMount() {
    if (this.state.token) {
      this.fetchSubjects(this.state.token);
    }
  }

  handleSessionExpired = (message) => {
    safeStorage.removeItem('token');
    safeStorage.removeItem('user');
    this.setState({
      token: '',
      user: null,
      subjects: [],
      selectedSubjectId: '',
      activeTab: 'notes',
      subjectError: '',
      authError: message || 'Session expired. Please log in again.'
    });
  };

  fetchSubjects = async (authToken = this.state.token) => {
    if (!authToken) return;
    this.setState({ subjectsLoading: true, subjectError: '' });
    try {
      const res = await fetch(`${API_BASE}/subjects`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await parseJsonSafe(res);

      if (res.status === 401 || res.status === 403) {
        this.handleSessionExpired(data.error || 'Session expired. Please log in again.');
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || 'Failed to load subjects.');
      }

      const list = Array.isArray(data)
        ? data
        : Array.isArray(data.subjects)
          ? data.subjects
          : [];

      this.setState((prev) => {
        const hasSelected = list.some((s) => String(s.id) === String(prev.selectedSubjectId));
        const nextSelectedId = hasSelected
          ? String(prev.selectedSubjectId)
          : list[0]?.id
            ? String(list[0].id)
            : '';
        return {
          subjects: list,
          selectedSubjectId: nextSelectedId
        };
      });
    } catch (err) {
      this.setState({ subjectError: err.message || 'Unable to load subjects.' });
    } finally {
      this.setState({ subjectsLoading: false });
    }
  };

  handleAuthSubmit = async (e) => {
    e.preventDefault();
    const { authMode, name, email, password } = this.state;

    if (!email.trim() || !password.trim()) {
      this.setState({ authError: 'Email and password are required.' });
      return;
    }

    this.setState({ authLoading: true, authError: '' });

    try {
      const endpoint = authMode === 'login' ? '/auth/login' : '/auth/register';
      const body =
        authMode === 'login'
          ? { email: email.trim(), password }
          : { name: name.trim() || 'Student', email: email.trim(), password };

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await parseJsonSafe(res);

      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed.');
      }

      if (authMode === 'register' && !data.token) {
        // Auto-login right after registering if register doesn't return a token
        const loginRes = await fetch(`${API_BASE}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim(), password })
        });
        const loginData = await parseJsonSafe(loginRes);
        if (!loginRes.ok) {
          throw new Error(loginData.error || 'Registered, but login failed.');
        }
        this.saveSession(loginData.token, loginData.user);
      } else {
        this.saveSession(data.token, data.user || { email: email.trim() });
      }
    } catch (err) {
      this.setState({ authError: err.message || 'Unable to connect to the server.' });
    } finally {
      this.setState({ authLoading: false });
    }
  };

  saveSession(token, user) {
    safeStorage.setItem('token', token);
    if (user) {
      safeStorage.setItem('user', JSON.stringify(user));
    }
    this.setState(
      { token, user, authError: '', password: '', subjectError: '' },
      () => this.fetchSubjects(token)
    );
  }

  handleLogout = () => {
    safeStorage.removeItem('token');
    safeStorage.removeItem('user');
    this.setState({
      token: '',
      user: null,
      subjects: [],
      selectedSubjectId: '',
      newSubjectTitle: '',
      subjectError: '',
      authError: '',
      name: '',
      email: '',
      password: '',
      activeTab: 'notes'
    });
  };

  handleCreateSubject = async (e) => {
    e.preventDefault();
    const { newSubjectTitle, token, creatingSubject } = this.state;
    if (creatingSubject || !token) return;

    if (!newSubjectTitle.trim()) {
      this.setState({ subjectError: 'Please enter a subject title.' });
      return;
    }

    this.setState({ creatingSubject: true, subjectError: '' });
    try {
      const res = await fetch(`${API_BASE}/subjects`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ title: newSubjectTitle.trim() })
      });
      const data = await parseJsonSafe(res);

      if (res.status === 401 || res.status === 403) {
        this.handleSessionExpired(data.error || 'Session expired. Please log in again.');
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || 'Could not create subject.');
      }

      const createdId = String(data.subjectId || data.subject?.id || '');
      this.setState(
        (prev) => ({
          newSubjectTitle: '',
          selectedSubjectId: createdId || prev.selectedSubjectId
        }),
        () => this.fetchSubjects(token)
      );
    } catch (err) {
      this.setState({ subjectError: err.message || 'Could not create subject.' });
    } finally {
      this.setState({ creatingSubject: false });
    }
  };

  renderAuthScreen() {
    const { authMode, name, email, password, authLoading, authError } = this.state;

    return (
      <div style={styles.authWrapper}>
        <div style={styles.authCard}>
          <h1 style={{ marginTop: 0, marginBottom: '6px' }}>PrepCheck</h1>
          <p style={styles.muted}>
            {authMode === 'login'
              ? 'Sign in to manage your study notes and generate quizzes.'
              : 'Create an account to get started.'}
          </p>

          <div style={styles.tabs}>
            <button
              type="button"
              onClick={() => this.setState({ authMode: 'login', authError: '' })}
              style={authMode === 'login' ? styles.activeTab : styles.tab}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => this.setState({ authMode: 'register', authError: '' })}
              style={authMode === 'register' ? styles.activeTab : styles.tab}
            >
              Register
            </button>
          </div>

          <form onSubmit={this.handleAuthSubmit} style={styles.form}>
            {authMode === 'register' && (
              <div style={styles.field}>
                <label style={styles.label}>Name</label>
                <input
                  type="text"
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => this.setState({ name: e.target.value })}
                  style={styles.input}
                />
              </div>
            )}

            <div style={styles.field}>
              <label style={styles.label}>Email</label>
              <input
                type="email"
                placeholder="test@prepcheck.com"
                value={email}
                onChange={(e) => this.setState({ email: e.target.value })}
                style={styles.input}
              />
            </div>

            <div style={styles.field}>
              <label style={styles.label}>Password</label>
              <input
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => this.setState({ password: e.target.value })}
                style={styles.input}
              />
            </div>

            <button type="submit" disabled={authLoading} style={styles.primaryBtn}>
              {authLoading
                ? 'Please wait...'
                : authMode === 'login'
                  ? 'Log In'
                  : 'Create Account'}
            </button>
          </form>

          {authError && <div style={styles.errorBox}>{authError}</div>}
        </div>
      </div>
    );
  }

  render() {
    const {
      token,
      user,
      activeTab,
      subjects,
      subjectsLoading,
      selectedSubjectId,
      newSubjectTitle,
      creatingSubject,
      subjectError
    } = this.state;

    if (!token) {
      return this.renderAuthScreen();
    }

    return (
      <div style={styles.page}>
        <header style={styles.header}>
          <div>
            <strong style={{ fontSize: '18px' }}>PrepCheck</strong>
            <span style={styles.userBadge}>
              {user?.name || user?.email || 'Logged In'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => this.setState({ activeTab: 'notes' })}
              style={activeTab === 'notes' ? styles.activeTab : styles.tab}
            >
              Notes &amp; Upload
            </button>
            <button
              type="button"
              onClick={() => this.setState({ activeTab: 'assistant' })}
              style={activeTab === 'assistant' ? styles.activeTab : styles.tab}
            >
              AI Study Assistant
            </button>
            <button type="button" onClick={this.handleLogout} style={styles.logoutBtn}>
              Log Out
            </button>
          </div>
        </header>

        <div style={styles.subjectBar}>
          <div style={styles.field}>
            <label style={styles.label}>Active Subject</label>
            <select
              value={selectedSubjectId}
              onChange={(e) => this.setState({ selectedSubjectId: e.target.value })}
              disabled={subjectsLoading && subjects.length === 0}
              style={styles.input}
            >
              {subjects.length > 0 ? (
                subjects.map((subj) => (
                  <option key={subj.id} value={String(subj.id)}>
                    #{subj.id} — {subj.title}
                  </option>
                ))
              ) : (
                <option value="">
                  {subjectsLoading ? 'Loading subjects...' : 'No subjects yet'}
                </option>
              )}
            </select>
          </div>

          <form onSubmit={this.handleCreateSubject} style={styles.inlineForm}>
            <input
              type="text"
              placeholder="New subject title..."
              value={newSubjectTitle}
              onChange={(e) => this.setState({ newSubjectTitle: e.target.value, subjectError: '' })}
              style={styles.input}
            />
            <button type="submit" disabled={creatingSubject} style={styles.secondaryBtn}>
              {creatingSubject ? 'Adding...' : '+ Add Subject'}
            </button>
          </form>
          {subjectError && <span style={styles.errorText}>{subjectError}</span>}
        </div>

        {activeTab === 'notes' ? (
          <NotesManager
            key={`notes-${selectedSubjectId}`}
            token={token}
            defaultSubjectId={selectedSubjectId}
            onAuthError={this.handleSessionExpired}
          />
        ) : (
          <StudyAssistant
            key={`ai-${selectedSubjectId}`}
            token={token}
            defaultSubjectId={selectedSubjectId}
            onAuthError={this.handleSessionExpired}
          />
        )}
      </div>
    );
  }
}

const styles = {
  page: {
    minHeight: '100vh',
    background: '#f8fafc',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    color: '#1f2937'
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px',
    padding: '14px 24px',
    background: '#ffffff',
    borderBottom: '1px solid #e5e7eb'
  },
  userBadge: {
    marginLeft: '10px',
    fontSize: '13px',
    color: '#4b5563',
    background: '#f3f4f6',
    padding: '3px 9px',
    borderRadius: '999px'
  },
  subjectBar: {
    maxWidth: '720px',
    margin: '16px auto 0',
    padding: '12px 20px',
    background: '#ffffff',
    border: '1px solid #e5e7eb',
    borderRadius: '8px',
    display: 'flex',
    flexWrap: 'wrap',
    gap: '14px',
    alignItems: 'flex-end'
  },
  inlineForm: {
    display: 'flex',
    gap: '8px',
    alignItems: 'center'
  },
  authWrapper: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#f8fafc',
    padding: '16px',
    fontFamily: 'system-ui, -apple-system, sans-serif'
  },
  authCard: {
    width: '100%',
    maxWidth: '400px',
    background: '#ffffff',
    padding: '24px',
    borderRadius: '10px',
    border: '1px solid #e5e7eb'
  },
  tabs: {
    display: 'flex',
    gap: '8px',
    marginBottom: '14px'
  },
  tab: {
    padding: '8px 14px',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    background: '#f9fafb',
    cursor: 'pointer'
  },
  activeTab: {
    padding: '8px 14px',
    border: '1px solid #2563eb',
    borderRadius: '6px',
    background: '#2563eb',
    color: '#fff',
    fontWeight: 600,
    cursor: 'pointer'
  },
  logoutBtn: {
    padding: '8px 12px',
    border: '1px solid #fecaca',
    borderRadius: '6px',
    background: '#fef2f2',
    color: '#b91c1c',
    fontWeight: 500,
    cursor: 'pointer'
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px'
  },
  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px'
  },
  label: {
    fontSize: '13px',
    fontWeight: 500
  },
  input: {
    padding: '8px 10px',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    fontSize: '14px'
  },
  primaryBtn: {
    padding: '10px 16px',
    border: 'none',
    borderRadius: '6px',
    background: '#2563eb',
    color: '#fff',
    fontWeight: 600,
    cursor: 'pointer'
  },
  secondaryBtn: {
    padding: '8px 12px',
    border: '1px solid #d1d5db',
    borderRadius: '6px',
    background: '#f9fafb',
    color: '#1f2937',
    fontWeight: 500,
    cursor: 'pointer'
  },
  muted: {
    color: '#6b7280',
    fontSize: '14px',
    marginTop: 0
  },
  errorBox: {
    marginTop: '12px',
    padding: '10px 12px',
    borderRadius: '6px',
    background: '#fef2f2',
    border: '1px solid #fecaca',
    color: '#b91c1c',
    fontSize: '14px'
  },
  errorText: {
    color: '#b91c1c',
    fontSize: '13px'
  }
};

export default App;
