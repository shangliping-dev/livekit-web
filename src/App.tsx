// src/App.tsx
import React, { useState, useEffect } from 'react';
import { LiveKitRoom, VideoConference } from '@livekit/components-react';
import '@livekit/components-styles';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { ToastContainer, toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { io, Socket } from 'socket.io-client';
import './App.css';

// 配置常量
const API_URL = import.meta.env.VITE_REG_URL;
//const API_URL = 'http://10.244.7.144:8085';
const LIVEKIT_URL = import.meta.env.VITE_LIVE_URL;
//const LIVEKIT_URL = 'ws://10.244.7.144:7880';
const DEFAULT_E2EE = false;
const DEFAULT_E2EE_KEY = '';
const DEVICE_ID_KEY = 'deviceId';
const SESSION_TOKEN_KEY = 'sessionToken';
const REGISTER_TOKEN_KEY = 'registerToken';

// 日志辅助函数
const logDebug = (step, status, data) => {
  console.log(JSON.stringify({ step, timestamp: new Date().toISOString(), status, data }, null, 2));
};

const App = () => {
  const [step, setStep] = useState('idle');
  const [registerToken, setRegisterToken] = useState('');
  const [sessionToken, setSessionToken] = useState('');
  const [deviceId, setDeviceId] = useState(null);
  const [e2eeEnabled, setE2EE] = useState(DEFAULT_E2EE);
  const [e2eeKey, setE2EEKey] = useState(DEFAULT_E2EE_KEY);
  const [hasLocationPermission, setHasLocationPermission] = useState(false);
  const [location, setLocation] = useState({ latitude: null, longitude: null });
  const [registerForm, setRegisterForm] = useState({ name: '', location: '', geoLocation: '', reserved: '' });
  const [isLoading, setIsLoading] = useState(false);

  // 初始化：检查定位权限和加载存储的 deviceId/registerToken
  useEffect(() => {
    const init = async () => {
      setIsLoading(true);
      logDebug('Initialization', 'start', { message: 'Starting initialization' });
      try {
        // 检查定位权限
        navigator.geolocation.getCurrentPosition(
          () => {
            setHasLocationPermission(true);
            logDebug('Initialization', 'location_permission', { status: 'granted' });
          },
          (error) => {
            setHasLocationPermission(false);
            logDebug('Initialization', 'location_permission_error', { message: error.message });
            toast.error('Location permission denied');
          },
          { enableHighAccuracy: false, timeout: 30000, maximumAge: 10000 }
        );

        // 加载存储的 deviceId 和 registerToken
        const storedDeviceId = localStorage.getItem(DEVICE_ID_KEY);
        const storedRegisterToken = localStorage.getItem(REGISTER_TOKEN_KEY);
        logDebug('Initialization', 'load_storage', {
          storedDeviceId: storedDeviceId || 'none',
          storedRegisterToken: storedRegisterToken ? storedRegisterToken.slice(0, 10) + '...' : 'none',
        });

        if (storedDeviceId) {
          setDeviceId(storedDeviceId);
          if (storedRegisterToken) {
            setRegisterToken(storedRegisterToken);
            logDebug('Initialization', 'registered_device', {
              message: 'Found deviceId and registerToken, proceeding to query_status',
              deviceId: storedDeviceId,
            });
            setStep('query_status');
          } else {
            logDebug('Initialization', 'missing_registerToken', {
              message: 'Found deviceId but no registerToken, proceeding to login',
              deviceId: storedDeviceId,
            });
            setStep('login');
          }
        } else {
          logDebug('Initialization', 'new_device', { message: 'No deviceId, starting from idle' });
          setStep('idle');
        }
      } catch (error) {
        logDebug('Initialization', 'error', { message: error.message });
        toast.error('Initialization failed');
      } finally {
        setIsLoading(false);
      }
    };
    init();
  }, []);

  // 获取设备信息和定位
  useEffect(() => {
    if (step === 'register' && hasLocationPermission) {
      setIsLoading(true);
      try {
        const deviceName = navigator.userAgent.slice(0, 50);
        setRegisterForm((prev) => ({ ...prev, name: deviceName }));
        navigator.geolocation.getCurrentPosition(
          (position) => {
            setLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
            logDebug('Fetch Location', 'success', { location: position.coords });
          },
          (error) => {
            logDebug('Fetch Location', 'warning', { message: error.message });
            setLocation({ latitude: null, longitude: null });
            toast.warn('Location unavailable, using defaults');
          }
        );
      } catch (error) {
        logDebug('Fetch Device/Location', 'error', { message: error.message });
        toast.error('Failed to fetch device info/location');
      } finally {
        setIsLoading(false);
      }
    }
  }, [step, hasLocationPermission]);

  // 登录
  const handleLogin = async () => {
    if (!hasLocationPermission) {
      logDebug('Login', 'error', { message: 'Location permission denied' });
      alert('Location permission required.');
      return;
    }
    setIsLoading(true);
    try {
      logDebug('Login', 'attempt', { apiUrl: `${API_URL}/auth/login` });
      const response = await axios.post(`${API_URL}/auth/login`, {
        username: 'device-user',
        password: '12345678',
      });
      const newRegisterToken = response.data.data.accessToken;
      setRegisterToken(newRegisterToken);
      localStorage.setItem(REGISTER_TOKEN_KEY, newRegisterToken);
      logDebug('Login', 'success', {
        registerToken: newRegisterToken.slice(0, 10) + '...',
        responseStatus: response.status,
      });
      toast.success('Login successful');
      setStep(deviceId ? 'query_status' : 'register');
    } catch (error) {
      logDebug('Login', 'error', {
        message: error.message,
        responseStatus: error.response?.status,
        responseData: error.response?.data,
      });
      toast.error(`Login failed: ${error.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 查询设备状态
  const queryDeviceStatus = async () => {
    setIsLoading(true);
    logDebug('Query Status', 'start', {
      deviceId,
      registerToken: registerToken ? registerToken.slice(0, 10) + '...' : 'none',
      apiUrl: `${API_URL}/devices/${deviceId}`,
    });
    try {
      const response = await axios.get(`${API_URL}/devices/${deviceId}`, {
        headers: { Authorization: `Bearer ${registerToken}` },
      });
      logDebug('Query Status', 'response', {
        status: response.status,
        data: response.data,
        statusJWT: response.data.data?.statusJWT,
        sessionJwt: response.data.data?.sessionJwt?.slice(0, 10) + '...' || 'none',
      });
      const { statusJWT, sessionJwt } = response.data.data;
      if (statusJWT === 'inline' && sessionJwt) {
        setSessionToken(sessionJwt);
        localStorage.setItem(SESSION_TOKEN_KEY, sessionJwt);
        logDebug('Query Status', 'success', {
          message: 'Device online, sessionToken retrieved',
          sessionToken: sessionJwt.slice(0, 10) + '...',
          statusJWT,
        });
        toast.success('Device authorized');
        setStep('connect');
      } else if (statusJWT === 'maintenance') {
        localStorage.removeItem(SESSION_TOKEN_KEY);
        setSessionToken('');
        logDebug('Query Status', 'maintenance', {
          message: 'Device in maintenance, proceeding to polling',
          statusJWT,
        });
        toast.info('Device in maintenance, waiting for authorization');
        setStep('polling');
      } else {
        logDebug('Query Status', 'warning', {
          message: 'Unexpected status, defaulting to polling',
          statusJWT,
          fullResponse: response.data,
        });
        toast.warn('Unexpected device status');
        setStep('polling');
      }
    } catch (error) {
      logDebug('Query Status', 'error', {
        message: error.message,
        responseStatus: error.response?.status,
        responseData: error.response?.data,
      });
      if (error.response?.status === 401) {
        logDebug('Query Status', 'relogin', { message: 'Unauthorized, attempting relogin' });
        localStorage.removeItem(REGISTER_TOKEN_KEY);
        setRegisterToken('');
        setStep('login');
        toast.error('Unauthorized, please login again');
      } else {
        logDebug('Query Status', 'error', {
          message: 'Status query failed, returning to idle',
          error: error.message,
        });
        toast.error(`Status query failed: ${error.message}`);
        setStep('idle');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // 触发状态查询
  useEffect(() => {
    if (step === 'query_status' && deviceId && registerToken) {
      logDebug('Query Status', 'trigger', { message: 'Starting device status query', deviceId });
      queryDeviceStatus();
    } else if (step === 'query_status') {
      logDebug('Query Status', 'missing_data', {
        message: 'Cannot query status, missing deviceId or registerToken',
        deviceId,
        registerToken: registerToken ? registerToken.slice(0, 10) + '...' : 'none',
      });
      setStep('login');
    }
  }, [step, deviceId, registerToken]);

  // WebSocket 更新（替换原轮询逻辑）
  useEffect(() => {
    let socket: Socket | null = null;
    let timeoutId: NodeJS.Timeout | null = null;

    if (step === 'polling' && deviceId && registerToken) {
      logDebug('WebSocket', 'started', { deviceId, apiUrl: API_URL });

      // 初始化 WebSocket
      socket = io(API_URL, {
        auth: { token: registerToken },
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
      });

      logDebug('WebSocket', 'initializing', { deviceId, apiUrl: API_URL });

      // 连接成功
      socket.on('connect', () => {
        logDebug('WebSocket', 'connected', { deviceId });
        socket!.emit('subscribeDevice', { id: deviceId });
      });

      // 接收状态更新
      socket.on('statusUpdate', (data: { id: number; statusJWT: string; sessionJwt?: string }) => {
        logDebug('WebSocket', 'response', {
          deviceId: data.id,
          statusJWT: data.statusJWT,
          sessionJwt: data.sessionJwt?.slice(0, 10) + '...' || 'none',
        });

        if (data.statusJWT === 'inline' && data.sessionJwt) {
          setSessionToken(data.sessionJwt);
          localStorage.setItem(SESSION_TOKEN_KEY, data.sessionJwt);
          socket!.disconnect();
          setStep('connect');
          toast.success('Authorization received');
        } else if (data.statusJWT === 'maintenance') {
          localStorage.removeItem(SESSION_TOKEN_KEY);
          setSessionToken('');
          logDebug('WebSocket', 'maintenance', {
            message: 'Device in maintenance, continuing to listen',
            statusJWT: data.statusJWT,
          });
          toast.info('Device in maintenance, waiting for authorization');
        } else {
          logDebug('WebSocket', 'warning', {
            message: 'Unexpected status, continuing to listen',
            statusJWT: data.statusJWT,
          });
          toast.warn('Unexpected device status');
        }
      });

      // 连接错误
      socket.on('connect_error', (error) => {
        logDebug('WebSocket', 'connect_error', {
          deviceId,
          error: error.message,
        });
        toast.error('WebSocket connection failed');
        // 不立即切换状态，继续尝试重连
      });

      // 服务器错误（包括认证失败）
      socket.on('error', (data: { message: string }) => {
        logDebug('WebSocket', 'error', {
          deviceId,
          message: data.message,
        });
        if (data.message.includes('unauthorized') || data.message.includes('Invalid token')) {
          socket!.disconnect();
          localStorage.removeItem(REGISTER_TOKEN_KEY);
          setRegisterToken('');
          setStep('login');
          toast.error('Unauthorized, please login again');
        } else {
          toast.error(`WebSocket error: ${data.message}`);
        }
      });

      // 设置 30 分钟超时
      timeoutId = setTimeout(() => {
        if (socket) {
          socket.disconnect();
          logDebug('WebSocket', 'timeout', { message: 'WebSocket timed out', deviceId });
          alert('Authorization timed out. Retry?');
          setStep('idle');
        }
      }, 30 * 60 * 1000);
    }

    // 清理
    return () => {
      if (socket) {
        socket.disconnect();
        logDebug('WebSocket', 'disconnected', { deviceId: deviceId ?? 'missing' });
      }
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [step, deviceId, registerToken]);

  // 注册设备
  const handleRegister = async () => {
    if (!registerForm.name || !registerForm.location) {
      logDebug('Register Device', 'error', { message: 'Missing required fields', form: registerForm });
      toast.error('Please fill name and location fields');
      return;
    }
    setIsLoading(true);
    try {
      const payload = {
        name: registerForm.name,
        status: 'maintenance',
        location: registerForm.location,
        geoLocation: registerForm.geoLocation || '',
        latitude: location.latitude || null,
        longitude: location.longitude || null,
        token: `token-${uuidv4()}`,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        reserved: registerForm.reserved || '',
      };
      logDebug('Register Device', 'attempt', { payload: { ...payload, token: payload.token.slice(0, 10) + '...' } });
      const response = await axios.post(`${API_URL}/devices`, payload, {
        headers: { Authorization: `Bearer ${registerToken}` },
      });
      const id = response.data.data?.data?.id;
      if (id) {
        setDeviceId(id);
        localStorage.setItem(DEVICE_ID_KEY, id);
        setStep('polling');
        logDebug('Register Device', 'success', { deviceId: id });
        toast.success('Device registered successfully');
      } else {
        throw new Error('No device ID in response');
      }
    } catch (error) {
      logDebug('Register Device', 'error', {
        message: error.message,
        responseStatus: error.response?.status,
        responseData: error.response?.data,
      });
      toast.error(`Registration failed: ${error.message}`);
    } finally {
      setIsLoading(false);
    }
  };
  const DebugPanel = () => {
    const [info] = useState(() => ({
      href: window.location.href,
      hostname: window.location.hostname,
      protocol: window.location.protocol,
      port: window.location.port,
      userAgent: navigator.userAgent,
      ipv6Hint: window.location.hostname.includes(':') ? '可能是IPv6地址' : 'IPv4或域名',
    }));

    return (
      <div style={{ background: '#f9f9f9', padding: '1rem', fontSize: '0.85rem', borderBottom: '1px solid #ccc' }}>
        <strong>🛠 调试信息</strong>
        <ul style={{ margin: 0, paddingLeft: '1rem' }}>
          <li>页面地址: {info.href}</li>
          <li>主机名: {info.hostname}</li>
          <li>协议: {info.protocol}</li>
          <li>端口: {info.port}</li>
          <li>IPv6提示: {info.ipv6Hint}</li>
          <li>User Agent: {info.userAgent}</li>
        </ul>
      </div>
    );
  };


  return (
    <div className="container">
      <DebugPanel /> {/* 👈 添加调试信息组件 */}
      {step === 'connect' && sessionToken ? (
        <LiveKitRoom serverUrl={LIVEKIT_URL} token={sessionToken} connect={true}>
          <VideoConference />
        </LiveKitRoom>
      ) : (
        <div className="form">
          {step === 'idle' && (
            <>
              {!hasLocationPermission && <p>Location permission is required.</p>}
              <button onClick={() => setStep('login')} disabled={isLoading || !hasLocationPermission}>
                Start Login
              </button>
            </>
          )}
          {step === 'login' && (
            <>
              <p>Using default credentials (device-user/12345678)</p>
              <button onClick={handleLogin} disabled={isLoading || !hasLocationPermission}>
                Confirm Login
              </button>
            </>
          )}
          {step === 'register' && (
            <>
              <p>Device Name: {registerForm.name || 'N/A'}</p>
              <p>Latitude: {location.latitude || 'N/A'}</p>
              <p>Longitude: {location.longitude || 'N/A'}</p>
              <input
                placeholder="Location (address)"
                value={registerForm.location}
                onChange={(e) => setRegisterForm((prev) => ({ ...prev, location: e.target.value }))}
              />
              <input
                placeholder="Geo Location (optional)"
                value={registerForm.geoLocation}
                onChange={(e) => setRegisterForm((prev) => ({ ...prev, geoLocation: e.target.value }))}
              />
              <input
                placeholder="Reserved (optional)"
                value={registerForm.reserved}
                onChange={(e) => setRegisterForm((prev) => ({ ...prev, reserved: e.target.value }))}
              />
              <button onClick={handleRegister} disabled={isLoading}>
                Confirm Registration
              </button>
            </>
          )}
          {step === 'query_status' && (
            <>
              <p>Querying device status (Device ID: {deviceId})...</p>
              <div className="loader" />
            </>
          )}
          {step === 'polling' && (
            <>
              <p>Waiting for authorization (Device ID: {deviceId})...</p>
              <div className="loader" />
            </>
          )}
          {isLoading && <div className="loader">Loading...</div>}
        </div>
      )}
      <ToastContainer />
    </div>
  );
};

export default App;