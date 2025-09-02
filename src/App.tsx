import React, { useState, useEffect } from 'react';
import { LiveKitRoom, VideoConference } from '@livekit/components-react';
import '@livekit/components-styles';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid'; // 用于生成设备 ID
import { ToastContainer, toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import './App.css'; // 自定义 CSS

// 配置常量
const API_URL = 'http://10.244.7.144:8085';
const LIVEKIT_URL = 'ws://10.244.7.144:7880';
const DEFAULT_E2EE = false;
const DEFAULT_E2EE_KEY = '';
const DEVICE_ID_KEY = 'deviceId';
const SESSION_TOKEN_KEY = 'sessionToken';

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

  // 初始化：检查定位权限和加载存储的 deviceId
  useEffect(() => {
    const init = async () => {
      setIsLoading(true);
      try {
        // 检查定位权限
        navigator.geolocation.getCurrentPosition(
          () => setHasLocationPermission(true),
          () => {
            setHasLocationPermission(false);
            toast.error('Location permission denied');
          },
          { enableHighAccuracy: false, timeout: 30000, maximumAge: 10000 }
        );

        // 加载存储的 deviceId
        const storedDeviceId = localStorage.getItem(DEVICE_ID_KEY);
        if (storedDeviceId) {
          setDeviceId(storedDeviceId);
          logDebug('Initialization', 'registered_device', { deviceId: storedDeviceId });
          setStep('query_status');
        } else {
          logDebug('Initialization', 'new_device', { message: 'New device' });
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
        const deviceName = navigator.userAgent.slice(0, 50); // 简化的设备名称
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
      const response = await axios.post(`${API_URL}/auth/login`, {
        username: 'device-user',
        password: '12345678',
      });
      logDebug('Login', 'success', { registerToken: response.data.data.accessToken.slice(0, 10) + '...' });
      setRegisterToken(response.data.data.accessToken);
      setStep(deviceId ? 'query_status' : 'register');
      toast.success('Login successful');
    } catch (error) {
      logDebug('Login', 'error', { message: error.message });
      toast.error(`Login failed: ${error.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 查询设备状态
  const queryDeviceStatus = async () => {
    setIsLoading(true);
    try {
      const response = await axios.get(`${API_URL}/devices/${deviceId}`, {
        headers: { Authorization: `Bearer ${registerToken}` },
      });
      const { statusJWT, sessionJwt } = response.data.data;
      logDebug('Query Status', 'response', { statusJWT, sessionJwt: sessionJwt?.slice(0, 10) + '...' });
      if (statusJWT === 'inline' && sessionJwt) {
        setSessionToken(sessionJwt);
        localStorage.setItem(SESSION_TOKEN_KEY, sessionJwt);
        setStep('connect');
        toast.success('Device authorized');
      } else if (statusJWT === 'maintenance') {
        localStorage.removeItem(SESSION_TOKEN_KEY);
        setSessionToken('');
        setStep('polling');
        toast.info('Device in maintenance, waiting for authorization');
      } else {
        setStep('polling');
        toast.warn('Unexpected device status');
      }
    } catch (error) {
      logDebug('Query Status', 'error', { message: error.message });
      if (error.response?.status === 401) {
        setStep('login');
        toast.error('Unauthorized, please login again');
      } else {
        toast.error(`Status query failed: ${error.message}`);
        setStep('idle');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // 轮询
  useEffect(() => {
    let interval;
    if (step === 'polling' && deviceId) {
      logDebug('Polling', 'started', { deviceId });
      interval = setInterval(async () => {
        try {
          const response = await axios.get(`${API_URL}/devices/${deviceId}`, {
            headers: { Authorization: `Bearer ${registerToken}` },
          });
          const { statusJWT, sessionJwt } = response.data.data;
          if (statusJWT === 'inline' && sessionJwt) {
            setSessionToken(sessionJwt);
            localStorage.setItem(SESSION_TOKEN_KEY, sessionJwt);
            clearInterval(interval);
            setStep('connect');
            toast.success('Authorization received');
          }
        } catch (error) {
          logDebug('Polling', 'error', { message: error.message });
          if (error.response?.status === 401) {
            clearInterval(interval);
            setStep('login');
            toast.error('Unauthorized, relogging');
          }
        }
      }, 5000);

      // 轮询超时
      setTimeout(() => {
        clearInterval(interval);
        logDebug('Polling', 'timeout', { message: 'Polling timed out' });
        alert('Authorization timed out. Retry?');
        setStep('idle');
      }, 30 * 60 * 1000);
    }
    return () => clearInterval(interval);
  }, [step, deviceId]);

  // 注册设备
  const handleRegister = async () => {
    if (!registerForm.name || !registerForm.location) {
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
      const response = await axios.post(`${API_URL}/devices`, payload, {
        headers: { Authorization: `Bearer ${registerToken}` },
      });
      const id = response.data.data?.data?.id;
      if (id) {
        setDeviceId(id);
        localStorage.setItem(DEVICE_ID_KEY, id);
        setStep('polling');
        toast.success('Device registered successfully');
      } else {
        throw new Error('No device ID in response');
      }
    } catch (error) {
      logDebug('Register Device', 'error', { message: error.message });
      toast.error(`Registration failed: ${error.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="container">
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