// MapLibre GL JS 是全局对象 maplibregl
// Papa Parse 是全局对象 Papa

let map;
let geojsonData = { type: 'FeatureCollection', features: [] };
let initialFeatures = []; 
const DATA_PATHS = [
    'data/part-00413-082b206e-f54a-4e41-8dbd-cb8c2e4f7401.c000.csv',
    'data/part-00005-082b206e-f54a-4e41-8dbd-cb8c2e4f7401.c000.csv'
];

// 优化后的价格分级和颜色映射 (使用 Plasma，并微调分级)
const PRICE_STOPS = [
    180, '#f0f921', // 低价 (明亮黄)
    400, '#fc7d0b', // 中低 (橙色)
    800, '#b12a90', // 中高 (紫色)
    1500, '#5d00a6', // 较高 (深紫)
    3000, '#0d0887' // 极高 (深蓝)
];

// 核心常量：高亮颜色
const HIGHLIGHT_COLOR = '#00FFFF'; // 青色，用于突出显示

// 1. 初始化地图 (引入暗色底图和新的图层结构)
function initializeMap() {
    map = new maplibregl.Map({
        container: 'map',
        style: {
            'version': 8,
            'glyphs': 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
            'sources': {
                // 🚀 优化点 1: 引入 MapTiler 的矢量底图（更精细/对比度更高）或使用 MapLibre 默认的 Carto Light
                'basemap-tiles': {
                    'type': 'raster',
                    'tiles': ['https://tiles.stadiamaps.com/tiles/stamen_toner_lite/{z}/{x}/{y}.png?api_key=YOUR_API_KEY'], // Stamen Toner Lite 是一种很好的低对比度底图
                    // 注意：Stadia Maps 需要 API Key。为最小运行，我们继续用 OSM，但用 JS 调整其灰度。
                    'tiles': ['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png'],
                    'tileSize': 256,
                    'attribution': '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                },
                'housing-data': {
                    'type': 'geojson',
                    'data': geojsonData,
                    'cluster': true, 
                    'clusterMaxZoom': 14, 
                    'clusterRadius': 50
                }
            },
            'layers': [
                // 🚀 优化点 2: 使用一个图层滤镜来降低底图的饱和度和亮度，模拟暗色/中性底图效果
                {
                    'id': 'osm',
                    'type': 'raster',
                    'source': 'basemap-tiles',
                    'paint': {
                         // 降低饱和度，增加对比度，让数据点更突出
                        'raster-saturation': -0.5, 
                        'raster-brightness-max': 0.7 
                    }
                },
                
                // 聚类层 (保持不变，或使用更柔和的颜色)
                {
                    'id': 'clusters',
                    'type': 'circle',
                    'source': 'housing-data',
                    'filter': ['has', 'point_count'],
                    'paint': {
                        'circle-color': '#777777', // 聚类点使用中性灰
                        'circle-radius': ['step', ['get', 'point_count'], 18, 100, 28, 750, 38], // 微调大小
                        'circle-stroke-width': 1,
                        'circle-stroke-color': '#fff'
                    }
                },
                // 聚类计数层 (保持不变)
                {
                    'id': 'cluster-count',
                    'type': 'symbol',
                    'source': 'housing-data',
                    'filter': ['has', 'point_count'],
                    'layout': {
                        'text-field': ['get', 'point_count_abbreviated'],
                        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
                        'text-size': 11 // 微调文字大小
                    },
                    'paint': {
                        'text-color': '#ffffff'
                    }
                },
                
                // 🚀 优化点 3: 添加一个 "高亮图层" (位于点图层之上)，用于交互反馈
                {
                    'id': 'housing-points-highlight',
                    'type': 'circle',
                    'source': 'housing-data',
                    'filter': ['==', 'listing_id', ''], // 初始时不显示任何点
                    'paint': {
                        'circle-color': HIGHLIGHT_COLOR,
                        'circle-radius': 16, // 比基础点大
                        'circle-opacity': 0.8,
                        'circle-stroke-width': 2,
                        'circle-stroke-color': '#fff'
                    }
                },
                
                // 房源点层：显示单个房源 (主要视觉编码层)
                {
                    'id': 'housing-points',
                    'type': 'circle',
                    'source': 'housing-data',
                    'filter': ['!', ['has', 'point_count']], 
                    'paint': {
                        'circle-color': ['interpolate', ['linear'], ['get', 'price'], ...PRICE_STOPS],
                        
                        // 🚀 优化点 4: 评分大小调整 - 增加低分和高分之间的差异
                        'circle-radius': ['interpolate', ['linear'], ['get', 'rating'],
                            3.0, 5,
                            4.0, 8,
                            5.0, 15 // 5星级房源点更大，视觉冲击力更强
                        ],
                        'circle-opacity': 0.85, // 略微提高不透明度
                        
                        // 🚀 优化点 5: 使用边框颜色区分"整套房源" (最贵、最重要房型)
                        'circle-stroke-width': ['case', 
                            ['==', ['get', 'room_type'], 'Entire home/apt'], 2, // 整套房源：粗黑边
                            1 // 其他：细边
                        ],
                        'circle-stroke-color': ['case',
                            ['==', ['get', 'room_type'], 'Entire home/apt'], '#000', // 整套房源：黑色边框
                            '#ffffff' // 其他：白色边框
                        ]
                    }
                }
            ]
        },
        center: [114.1694, 22.29], 
        zoom: 12
    });

    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    
    // =========================================================
    // 🚀 优化点 6: 交互处理 (使用 setFilter 实现高亮)
    // =========================================================
    
    // 点击事件处理：显示 Popup
    map.on('click', 'housing-points', function (e) {
        const item = e.features[0].properties;
        
        // 点击时设置高亮图层过滤器，将其设置为仅显示当前点击的 feature
        map.setFilter('housing-points-highlight', ['==', 'listing_id', item.listing_id]);
        
        const popupContent = `
            <h3>${item.name}</h3>
            <p>
                <strong>🏠 房型:</strong> ${item.room_type}<br>
                <strong>💰 日均价:</strong> ${item.currency}${item.price.toFixed(0)}<br>
                <strong>⭐ 评分:</strong> ${item.rating.toFixed(2)} (${item.rating >= 4.5 ? '推荐!' : '不错'})<br>
                <strong>🛌 床位数:</strong> ${item.beds || 0}<br>
                <strong>👥 最多容纳:</strong> ${item.guests || 0}人
            </p>
        `;

        new maplibregl.Popup({ offset: 15 })
            .setLngLat(e.lngLat)
            .setHTML(popupContent)
            .addTo(map);
    });

    // 鼠标悬停事件处理：动态设置高亮图层过滤器
    let hoveredListingId = null;
    map.on('mousemove', 'housing-points', function (e) {
        if (e.features.length > 0) {
            if (hoveredListingId !== e.features[0].properties.listing_id) {
                hoveredListingId = e.features[0].properties.listing_id;
                map.setFilter('housing-points-highlight', ['==', 'listing_id', hoveredListingId]);
            }
            map.getCanvas().style.cursor = 'pointer';
        }
    });

    // 鼠标移出事件处理：移除高亮
    map.on('mouseleave', 'housing-points', function () { 
        hoveredListingId = null;
        map.setFilter('housing-points-highlight', ['==', 'listing_id', '']);
        map.getCanvas().style.cursor = '';
    });

    // 地图加载完成后加载数据
    map.on('load', loadAllData);
}

// 2. 数据加载 (保持不变)
async function fetchAndParseCSV(url) {
    // ... (函数内容保持不变)
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`网络错误 ${res.status}`);
        const text = await res.text();

        return new Promise((resolve, reject) => {
            Papa.parse(text, {
                header: true,
                skipEmptyLines: true,
                dynamicTyping: true,
                complete: function(results) {
                    if (results.errors.length > 0) {
                        console.warn(`文件 ${url} 存在解析错误:`, results.errors);
                    }
                    resolve(results.data);
                },
                error: function(err) {
                    reject(new Error(`Papa Parse 错误: ${err.message}`));
                }
            });
        });

    } catch (err) {
        console.error(`加载文件 ${url} 失败:`, err);
        return [];
    }
}

function dataToGeoJSON(rawData) {
    return rawData.map(r => {
        const price = parseFloat(r.ttm_avg_rate_native) || 0;
        const rating = parseFloat(r.rating_overall) || 0;
        const lat = parseFloat(r.latitude) || 0;
        const lon = parseFloat(r.longitude) || 0;

        // 过滤无效数据点
        if (lat === 0 || lon === 0 || price === 0 || rating === 0) return null;

        const currencySymbol = r.currency === 'HKD' ? 'HK$' : '¥';

        return {
            type: 'Feature',
            geometry: {
                type: 'Point',
                coordinates: [lon, lat] // MapLibre 使用 [lng, lat] 格式
            },
            properties: {
                'price': price,
                'rating': rating,
                'room_type': r.room_type ?? '',
                'name': r.listing_name ?? r.name ?? '未知房源',
                'currency': currencySymbol,
                'beds': parseInt(r.beds) || 0,
                'guests': parseInt(r.guests) || 0,
                'listing_id': r.listing_id // 必须保留 ID 用于高亮
            }
        };
    }).filter(f => f !== null);
}

async function loadAllData() {
    console.log(`开始加载 ${DATA_PATHS.length} 个数据文件...`);
    
    const allDataPromises = DATA_PATHS.map(path => fetchAndParseCSV(path));
    const results = await Promise.all(allDataPromises);

    const mergedRawData = results.flat();
    
    initialFeatures = dataToGeoJSON(mergedRawData);
    console.log(`总共加载并清理了 ${initialFeatures.length} 条有效房源记录。`);
    
    updateFilterOptions(initialFeatures);
    
    renderMap(initialFeatures);
    renderLegend();
}

// 3. 辅助函数：更新筛选器选项 (保持不变)
function updateFilterOptions(features) {
    const roomTypes = new Set(features.map(f => f.properties.room_type).filter(Boolean));
    const select = document.getElementById('room-type-filter');
    
    select.innerHTML = '<option value="all">所有房型</option>';
    ['Entire home/apt', 'Private room', 'Shared room'].forEach(preferredType => {
        if (roomTypes.has(preferredType)) {
            const option = document.createElement('option');
            option.value = preferredType;
            option.textContent = preferredType;
            select.appendChild(option);
        }
    });
    // 添加其他未被预设的类型
     roomTypes.forEach(type => {
        if (!['Entire home/apt', 'Private room', 'Shared room'].includes(type)) {
            const option = document.createElement('option');
            option.value = type;
            option.textContent = type;
            select.appendChild(option);
        }
    });
}

// 4. 渲染数据点到地图 (保持不变)
function renderMap(features) {
    geojsonData.features = features;
    
    if (map.getSource('housing-data')) {
        map.getSource('housing-data').setData(geojsonData);
    } 
}

// 5. 筛选逻辑 (保持不变)
function applyFilters() {
    const roomTypeFilter = document.getElementById('room-type-filter').value;
    const minRating = parseFloat(document.getElementById('min-rating').value);

    let filterExpression = ['all', ['>', ['get', 'price'], 0], ['>', ['get', 'rating'], 0]];

    filterExpression.push(['>=', ['get', 'rating'], minRating]);

    if (roomTypeFilter !== 'all') {
        filterExpression.push(['==', ['get', 'room_type'], roomTypeFilter]);
    }
    
    map.setFilter('housing-points', filterExpression);
    map.setFilter('clusters', ['all', ['has', 'point_count'], ...filterExpression.slice(1)]);
    map.setFilter('cluster-count', ['all', ['has', 'point_count'], ...filterExpression.slice(1)]);
}

// 6. 图例渲染 (保持不变)
function renderLegend() {
    const legendEl = document.getElementById('legend');
    
    let priceLegendHtml = '<strong>价格 (日均价, CNY/HKD)</strong>';
    for (let i = 0; i < PRICE_STOPS.length; i += 2) {
        const value = PRICE_STOPS[i];
        const color = PRICE_STOPS[i + 1];
        let label;
        if (i === 0) {
            label = `¥/HK$${value} 以下 (低价)`;
        } else if (i === PRICE_STOPS.length - 2) {
            label = `¥/HK$${PRICE_STOPS[i-2]} - ${value} (极高价)`;
        } else {
            label = `¥/HK$${PRICE_STOPS[i-2]} - ${value}`;
        }
        
        priceLegendHtml += `<div class="legend-item"><span class="legend-color" style="background-color: ${color};"></span>${label}</div>`;
    }
    
    // 添加房型/边框图例
    priceLegendHtml += '<br><strong>房型边框</strong>';
    priceLegendHtml += `<div class="legend-item"><span class="legend-color" style="background-color: transparent; border: 2px solid #000;"></span>整套房源 (重要)</div>`;
    priceLegendHtml += `<div class="legend-item"><span class="legend-color" style="background-color: transparent; border: 1px solid #fff;"></span>其他房型</div>`;

    legendEl.innerHTML = priceLegendHtml;
}


// 页面加载时执行
document.addEventListener('DOMContentLoaded', () => {
    initializeMap(); 
});

// 将 applyFilters 暴露到全局
window.applyFilters = applyFilters;