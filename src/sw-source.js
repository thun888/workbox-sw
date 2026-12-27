import { registerRoute } from 'workbox-routing';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { clientsClaim, skipWaiting } from 'workbox-core';
import { getColor } from './weather.js';

// 只缓存可以确认成功的完整响应。opaque 响应无法区分成功和错误，直接跳过。
const cacheSuccessfulResponses = {
  cacheWillUpdate: ({ response }) => {
    if (response.type === 'opaque') return null;
    return response.status === 200 ? response : null;
  }
};

// CDN 资源缓存策略
registerRoute(
  ({ url }) => 
    url.origin === 'https://static.hzchu.top' || 
    url.origin === 'https://raw.hzchu.top' ||
    url.origin === 'https://emoticons.hzchu.top' ||
    url.origin === 'https://api.iconify.design',
  new CacheFirst({
    cacheName: 'cdn-resources',
    plugins: [
      new ExpirationPlugin({
        maxAgeSeconds: 90 * 24 * 60 * 60,
        maxEntries: 200
      }),
      cacheSuccessfulResponses
    ]
  })
);

// JS/CSS 资源缓存策略
registerRoute(
  ({ url, request }) => {
    const isJsOrCss = request.destination === 'script' || request.destination === 'style';
    const isTargetOrigin = url.origin === self.location.origin;
    return isJsOrCss && isTargetOrigin;
  },
  new StaleWhileRevalidate({
    cacheName: 'js-css-resources-local',
    plugins: [
      new ExpirationPlugin({
        maxAgeSeconds: 7 * 24 * 60 * 60,
        maxEntries: 100
      }),
      cacheSuccessfulResponses
    ]
  })
);
// Artalk 资源缓存策略
registerRoute(
  ({ url, request }) => {
    const isJsOrCss = request.destination === 'script' || request.destination === 'style';
    const isTargetOrigin = 
      url.origin === 'https://artalk.hzchu.top';
    return isJsOrCss && isTargetOrigin;
  },
  new CacheFirst({
    cacheName: 'js-css-resources-artalk',
    plugins: [
      new ExpirationPlugin({
        maxAgeSeconds: 90 * 24 * 60 * 60,
        maxEntries: 50
      }),
      cacheSuccessfulResponses
    ]
  })
);

// JS/CSS 资源缓存策略
registerRoute(
  ({ url, request }) => {
    const isJsOrCss = request.destination === 'script' || request.destination === 'style';
    const isTargetOrigin = 
      url.origin === 'https://sdk.jinrishici.com';
    return isJsOrCss && isTargetOrigin;
  },
  new CacheFirst({
    cacheName: 'js-css-resources-external',
    plugins: [
      new ExpirationPlugin({
        maxAgeSeconds: 90 * 24 * 60 * 60,
        maxEntries: 50
      }),
      cacheSuccessfulResponses
    ]
  })
);

// hdslb.com 请求处理（无referrer）
registerRoute(
  ({ url }) => {
    // 匹配 hdslb.com 及其子域名
    return url.host === 'hdslb.com' || url.host.endsWith('.hdslb.com');
  },
  async ({ request, event }) => {
    try {
      // 创建新的请求对象，设置 referrer policy 为 no-referrer
      const newRequest = new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        mode: request.mode,
        credentials: request.credentials,
        cache: request.cache,
        redirect: request.redirect,
        referrerPolicy: 'no-referrer'
      });
      return fetch(newRequest);
    } catch (error) {
      console.error('hdslb.com request error:', error);
      return fetch(request);
    }
  }
);

// 本地处理B站API请求，去掉referrer
registerRoute(
  ({ url }) => {
    // 匹配 box.api.hzchu.top
    return url.host === 'box.api.hzchu.top' && url.pathname.startsWith('/api/biliinfo/get_video_info');
  },
  async ({ request, event }) => {
    try {
      // 创建新的请求对象，代理到 https://blog.hzchu.top/_eoapi/get_bilibili_video_info?bvid=

      // 提取查询参数
      const originalUrl = new URL(request.url);
      const bvid = originalUrl.searchParams.get('bvid');
      const targetUrl = `https://blog.hzchu.top/_eoapi/get_bilibili_video_info?bvid=${bvid}`;

      const newRequest = new Request(targetUrl, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        mode: request.mode,
        credentials: request.credentials,
        cache: request.cache,
        redirect: request.redirect,
        // referrerPolicy: 'no-referrer'
      });

      const response = await fetch(newRequest);
      if (response.ok) {
        return response;
      } else {
        if (response.status === 404) {
          console.warn('当前请求非EO环境，正在回退到普通接口');
        } else {
            console.error('biliinfo request failed with status:', response.status);
        }
        return fetch(request);
      }

    } catch (error) {
      console.error('biliinfo request error:', error);
      return fetch(request);
    }
  }
);

// 在EO可用时，使用EO进行请求，否则回退到fetch
registerRoute(
  ({ url }) => {
    // 匹配 https://generate-cloud-image.hzchu.top/v1/image?format=json
    return url.href.startsWith('https://generate-cloud-image.hzchu.top/v1/image?format=json');
  },
  async ({ request, event }) => {
    try {
      // 创建新的请求对象，代理到 https://blog.hzchu.top/_eoapi/get_weather_info
      const targetUrl = `https://blog.hzchu.top/_eoapi/get_weather_info`;

      const newRequest = new Request(targetUrl, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        mode: request.mode,
        credentials: request.credentials,
        cache: request.cache,
        redirect: request.redirect,
        // referrerPolicy: 'no-referrer'
      });

      const response = await fetch(newRequest);
      if (response.ok) {
        const jsonData = await response.json();
        const weatherCode = Number(jsonData["current"]["weather"]);
        if (weatherCode >= 300) weatherCode -= 300;
        const result = {
          // "scan_target": "广州",
          // "level": "city",
          "weather_code": weatherCode,
          "color": getColor(weatherCode),
          "cloud_count": weatherCode + 2
        }
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else {
        if (response.status === 404) {
          console.warn('当前请求非EO环境，正在回退到普通接口');
        } else {
            console.error('get_weather_info request failed with status:', response.status);
        }
        return fetch(request);
      }
    } catch (error) {
      console.error('get_weather_info request error:', error);
      return fetch(request);
    }
  }
);


// 立即激活
skipWaiting();
clientsClaim();

// Worker 重新安装/更新时清除所有缓存
self.addEventListener('activate', (event) => {
  event.waitUntil(
    clearAllCaches().then((result) => {
      console.log('[SW] 重新激活，已清除缓存:', result);
    })
  );
});

// 请求计数器
let totalRequests = 0;

self.addEventListener('fetch', (event) => {
  totalRequests++;
});

// API: 获取缓存统计信息
self.addEventListener('message', async (event) => {
  if (event.data && event.data.type === 'GET_REQUEST_COUNT') {
    event.ports[0].postMessage({ totalRequests });
  } else if (event.data && event.data.type === 'CLEAR_CACHE') {
    const result = await clearAllCaches();
    event.ports[0].postMessage(result);
  }
});

async function clearAllCaches() {
  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.map(name => caches.delete(name)));
  totalRequests = 0;
  return { success: true, message: '所有缓存已清除' };
}
