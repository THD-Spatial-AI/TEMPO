import React, { useState, useMemo, useEffect, useRef } from 'react';
import { FiUpload, FiTrash2, FiBarChart2, FiDownload, FiClock, FiTrendingUp, FiActivity, FiDatabase, FiFileText, FiChevronDown, FiChevronUp } from './ui/icons';
import ReactECharts from './ui/EChart';
import DataTablePanel from './timeseries/DataTablePanel';
import TimeSeriesFilterSidebar from './timeseries/TimeSeriesFilterSidebar';
import TimeSeriesChart from './timeseries/TimeSeriesChart';
import Papa from 'papaparse';
import { fetchTemplate } from '../utils/templateFetch';
import { useData } from '../context/DataContext';
import { regenerateDemandSeries } from '../services/demandlibClient';
import { expectedTimestepCount } from '../services/demandProfiles';
import { modelTimeWindow } from '../utils/modelTimeWindow';
import SaveBar from './ui/SaveBar';
import TimeSeriesGuide from './timeseries/TimeSeriesGuide';
import { confirmAction } from './ui/confirm';
import useFixTarget from '../hooks/useFixTarget';
import { fixKey, revealFix } from '../services/fixIntent';

const TimeSeries = () => {
  const { timeSeries, setTimeSeries, getCurrentModel } = useData();
  const currentModel = getCurrentModel();
  const chartRef = useRef(null);
  const [showGuide, setShowGuide] = useState(false);
  
  const [selectedTimeSeries, setSelectedTimeSeries] = useState(null);
  const [regeneratingDemand, setRegeneratingDemand] = useState(false);
  const [chartType, setChartType] = useState('line'); // 'line', 'bar', 'scatter'
  const [showStats, setShowStats] = useState(true);
  const [selectedColumns, setSelectedColumns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editPopup, setEditPopup] = useState(null); // {x, y, value, seriesName, dataIndex, dateLabel}
  const [isDragging, setIsDragging] = useState(false);
  const dragStateRef = useRef(null); // {seriesName, dataIndex, startY, startValue}
  const [viewMode, setViewMode] = useState('weeks2');
  const [viewMonth, setViewMonth] = useState(0);
  const [viewSeason, setViewSeason] = useState('DJF');
  const [viewCustomStart, setViewCustomStart] = useState('');
  const [viewCustomEnd, setViewCustomEnd] = useState('');
  const [viewResolution, setViewResolution] = useState('hourly');
  const [colSearch, setColSearch] = useState('');

  // Handle global mouse up to stop dragging
  useEffect(() => {
    const handleGlobalMouseUp = () => {
      setIsDragging(false);
      dragStateRef.current = null;
    };
    
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => {
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (chartRef.current) {
        try {
          const instance = chartRef.current.getEchartsInstance();
          if (instance) {
            instance.dispose();
          }
        } catch (e) {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  // Simple notification function
  const showNotification = (message, type = 'info') => {
    alert(message);
  };

  // Fallback CSV files per templateId when model.timeSeries is empty (e.g. after reload)
  const TEMPLATE_CSV_FILES = {
    'german':   ['german_demand_2024.csv'],
    'european': ['european_demand_2024.csv'],
    'chilean':  ['total_demand_2024.csv', 'resource_pv_2024.csv', 'resource_wind_2024.csv'],
    'chile':    ['total_demand_2024.csv', 'resource_pv_2024.csv', 'resource_wind_2024.csv'],
    'usa':      [],
  };

  // Load CSV files from template when model loads
  useEffect(() => {
    const loadTemplateTimeSeriesFiles = async () => {
      if (!currentModel) {
        return;
      }

      // Check if we already have properly formatted CSV data for this model
      const hasProperCSVData = timeSeries.some(ts => 
        ts.modelId === currentModel.id && 
        (ts.source === 'template' || ts.source === 'calliope_yaml') && 
        ts.columns && 
        ts.columns.length > 1 && // date + at least one data column
        typeof ts.data?.[0] === 'object' // Proper row objects
      );
      
      if (hasProperCSVData) {
        console.log('CSV data already loaded for this model');
        return; // Already loaded
      }

      // If this model was imported from a Calliope YAML, don't attempt a network re-fetch
      // (the data lives in the timeSeries state and may just be temporarily stale due to
      //  the async backend ID swap — DataContext will sync the modelIds shortly)
      if (currentModel.metadata?.source === 'calliope_yaml') {
        return;
      }

      setLoading(true);
      
      try {
        // Get templateId first so we can use it for the fallback file list
        let templateId = currentModel.metadata?.templateId;
        // Infer from model name if not stored
        if (!templateId) {
          const nameLower = (currentModel.name || '').toLowerCase();
          if (nameLower.includes('german')) templateId = 'german';
          else if (nameLower.includes('chilean') || nameLower.includes('chile')) templateId = 'chilean';
          else if (nameLower.includes('european') || nameLower.includes('europe')) templateId = 'european';
          else if (nameLower.includes('usa') || nameLower.includes('american')) templateId = 'usa';
        }

        // Get unique CSV files from the model's timeseries; fall back to known template file list
        let uniqueFiles = [...new Set((currentModel.timeSeries || []).map(ts => ts.file).filter(Boolean))];
        if (uniqueFiles.length === 0 && templateId && TEMPLATE_CSV_FILES[templateId]) {
          uniqueFiles = TEMPLATE_CSV_FILES[templateId];
        }
        
        console.log('Unique CSV files to load:', uniqueFiles);
        
        if (uniqueFiles.length === 0) {
          console.log('No CSV files found in model timeSeries');
          setLoading(false);
          return;
        }
        
        const loadedTimeSeries = [];
        
        for (const fileName of uniqueFiles) {
          try {
            // Map template IDs to actual folder names
            const templateFolderMap = {
              'european': 'european_network',
              'chilean': 'chilean_energy_grid',
              'chile':   'chilean_energy_grid',
              'german': 'german_energy_system',
              'usa': 'usa_energy_system'
            };
            
            // Get the actual folder name
            const templateFolder = templateFolderMap[templateId] || templateId || 'european_network';
            
            console.log('Template ID:', templateId, '-> Folder:', templateFolder, 'for file:', fileName);
            
            // Clean up fileName - extract just the CSV filename
            let cleanFileName = fileName;
            if (fileName.includes('timeseries_data/')) {
              cleanFileName = fileName.split('timeseries_data/').pop();
            } else if (fileName.includes('/')) {
              cleanFileName = fileName.split('/').pop();
            }
            
            const filePath = `${templateFolder}/timeseries_data/${cleanFileName}`;
            
            console.log('Loading CSV file:', filePath);
            
            const response = await fetchTemplate(filePath);
            
            if (!response.ok) {
              console.warn(`Could not load ${cleanFileName} from ${filePath}`, response.status);
              continue;
            }
            
            const csvText = await response.text();
            
            // Check if we got HTML instead of CSV (error page)
            if (csvText.trim().startsWith('<!DOCTYPE') || csvText.trim().startsWith('<html')) {
              console.error(`Got HTML instead of CSV for ${cleanFileName}. File not found at ${filePath}`);
              continue;
            }
            
            console.log(`Loaded ${cleanFileName}, size: ${csvText.length} bytes`);
            
            // Parse CSV with PapaParse
            Papa.parse(csvText, {
              header: true,
              dynamicTyping: true,
              skipEmptyLines: true,
              complete: (results) => {
                const columns = results.meta.fields || [];
                const data = results.data;
                
                console.log('CSV Parsed:', fileName);
                console.log('Columns:', columns);
                console.log('First Row:', data[0]);
                console.log('Row Count:', data.length);

                // Calculate statistics
                const statistics = {};
                columns.forEach(col => {
                  const values = data.map(row => parseFloat(row[col])).filter(v => !isNaN(v));
                  if (values.length > 0) {
                    statistics[col] = {
                      min: Math.min(...values),
                      max: Math.max(...values),
                      mean: values.reduce((a, b) => a + b, 0) / values.length,
                      sum: values.reduce((a, b) => a + b, 0)
                    };
                  }
                });

                const timeseriesObj = {
                  id: `${currentModel.id}_${cleanFileName}_${Date.now()}`,
                  name: cleanFileName.replace('.csv', ''),
                  fileName: cleanFileName,
                  uploadedAt: new Date().toISOString(),
                  data: data,
                  columns: columns,
                  dateColumn: columns[0], // First column is date
                  dataColumns: columns.slice(1), // Rest are data columns
                  rowCount: data.length,
                  statistics: statistics,
                  modelId: currentModel.id,
                  modelName: currentModel.name,
                  source: 'template'
                };
                
                console.log('Created TimeSeries Object:', timeseriesObj);

                loadedTimeSeries.push(timeseriesObj);
              }
            });
          } catch (error) {
            console.warn(`Error loading ${fileName}:`, error);
          }
        }
        
        // Wait for all async Papa.parse calls to complete
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // Add loaded timeseries to state
        if (loadedTimeSeries.length > 0) {
          console.log(`Adding ${loadedTimeSeries.length} CSV files to timeSeries state`);
          setTimeSeries(prev => {
            // Remove old template CSV files for this model and add new ones
            const filtered = prev.filter(ts => 
              !(ts.modelId === currentModel.id && ts.source === 'template' && ts.columns?.length > 2)
            );
            return [...filtered, ...loadedTimeSeries];
          });
        } else {
          console.warn('No timeseries files were successfully loaded');
        }
      } catch (error) {
        console.error('Error loading template timeseries:', error);
      } finally {
        setLoading(false);
      }
    };

    loadTemplateTimeSeriesFiles();
  }, [currentModel?.id]);

  // Filtered + downsampled rows for chart rendering
  const { filteredData, filteredIndices } = useMemo(() => {
    if (!selectedTimeSeries?.data) return { filteredData: [], filteredIndices: [] };
    const data = selectedTimeSeries.data;
    const dateCol = selectedTimeSeries.dateColumn || selectedTimeSeries.columns?.[0];
    const SEASON_MONTHS = { DJF: [11, 0, 1], MAM: [2, 3, 4], JJA: [5, 6, 7], SON: [8, 9, 10] };

    // Step 1: row filtering by date range
    let indices = data.map((_, i) => i);
    if (viewMode === 'weeks2') {
      indices = indices.slice(0, Math.min(14 * 24, data.length));
    } else if (viewMode === 'month' && dateCol) {
      indices = indices.filter(i => { const d = new Date(data[i][dateCol]); return !isNaN(d) && d.getMonth() === viewMonth; });
    } else if (viewMode === 'seasonal' && dateCol) {
      const months = SEASON_MONTHS[viewSeason] || [];
      indices = indices.filter(i => { const d = new Date(data[i][dateCol]); return !isNaN(d) && months.includes(d.getMonth()); });
    } else if (viewMode === 'custom' && viewCustomStart && viewCustomEnd && dateCol) {
      const start = new Date(viewCustomStart), end = new Date(viewCustomEnd);
      indices = indices.filter(i => { const d = new Date(data[i][dateCol]); return !isNaN(d) && d >= start && d <= end; });
    }

    let rows = indices.map(i => data[i]);
    const dataCols = selectedTimeSeries.dataColumns || selectedTimeSeries.columns?.slice(1) || [];

    // Step 2: resolution downsampling (daily / weekly average)
    if ((viewResolution === 'daily' || viewResolution === 'weekly') && rows.length > 0 && dateCol) {
      const groups = new Map();
      rows.forEach((row, fi) => {
        const d = new Date(row[dateCol]);
        if (isNaN(d)) return;
        let key;
        if (viewResolution === 'daily') {
          key = d.toISOString().slice(0, 10);
        } else {
          const ws = new Date(d); ws.setDate(d.getDate() - d.getDay());
          key = ws.toISOString().slice(0, 10);
        }
        if (!groups.has(key)) groups.set(key, { sum: {}, count: 0, fi });
        const g = groups.get(key); g.count++;
        dataCols.forEach(col => { g.sum[col] = (g.sum[col] || 0) + (parseFloat(row[col]) || 0); });
      });
      rows = Array.from(groups.entries()).map(([key, g]) => {
        const out = { [dateCol]: key };
        dataCols.forEach(col => { out[col] = g.sum[col] / g.count; });
        return out;
      });
      indices = Array.from(groups.values()).map(g => indices[g.fi]);
    }

    return { filteredData: rows, filteredIndices: indices };
  }, [selectedTimeSeries, viewMode, viewMonth, viewSeason, viewCustomStart, viewCustomEnd, viewResolution]);

  // Get all timeseries for current model
  const modelTimeSeries = useMemo(() => {
    if (!currentModel) {
      return timeSeries;
    }
    
    // Filter timeseries for current model
    // Only show full CSV files (with multiple columns), not individual column data
    return timeSeries.filter(ts => 
      ts.modelId === currentModel.id && 
      ts.columns && 
      ts.columns.length > 1 && // Must have more than just date column
      ts.data && 
      Array.isArray(ts.data) && 
      ts.data.length > 0 &&
      typeof ts.data[0] === 'object' // Data should be array of objects
    );
  }, [timeSeries, currentModel]);

  // Handle file upload
  // A readiness Fix link: select the series the issue names, or point at Upload when it is missing.
  useFixTarget('TimeSeries', (t) => {
    const want = String(t.id || '').toLowerCase().replace(/\.csv$/, '');
    const ts = modelTimeSeries.find(x => [x.fileName, x.name]
      .some(n => n && String(n).toLowerCase().replace(/\.csv$/, '') === want));
    if (!ts) {
      revealFix(fixKey('timeseries-upload'));
      return;
    }
    setSelectedTimeSeries(ts);
    setSelectedColumns(getDataColumns(ts).slice(0, 5));
    revealFix(fixKey('timeseries', ts.id));
  });

  const uploadFile = (file) => handleFileUpload({ target: { files: [file], value: null } });

  const handleFileUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    Papa.parse(file, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: true,
      complete: (results) => {
        const columns = results.meta.fields || [];
        const data = results.data;

        // Calculate statistics
        const statistics = {};
        columns.forEach(col => {
          const values = data.map(row => parseFloat(row[col])).filter(v => !isNaN(v));
          if (values.length > 0) {
            statistics[col] = {
              min: Math.min(...values),
              max: Math.max(...values),
              mean: values.reduce((a, b) => a + b, 0) / values.length,
              sum: values.reduce((a, b) => a + b, 0)
            };
          }
        });

        // Detect type: if first column values parse as dates → timeseries, else data_table
        const firstVal = data[0] ? String(data[0][columns[0]]) : '';
        const looksLikeDate = firstVal && !isNaN(Date.parse(firstVal));
        const tsType = looksLikeDate ? 'timeseries' : 'data_table';

        const newTimeSeries = {
          id: Date.now().toString(),
          name: file.name.replace('.csv', ''),
          fileName: file.name,
          uploadedAt: new Date().toISOString(),
          data: data,
          columns: columns,
          type: tsType,
          dateColumn: looksLikeDate ? columns[0] : null,
          dataColumns: looksLikeDate ? columns.slice(1) : columns,
          rowCount: data.length,
          statistics: statistics,
          modelId: currentModel?.id || null,
          modelName: currentModel?.name || 'No Model',
          source: 'uploaded',
          // Data table config (for Calliope 0.7 data_tables)
          dataTableConfig: tsType === 'data_table' ? { rows: columns[0], columns: '', add_dims: {} } : null,
        };

        setTimeSeries([...timeSeries, newTimeSeries]);
        setSelectedTimeSeries(newTimeSeries);
        // Auto-select first 2-3 data columns (not including date column)
        setSelectedColumns(columns.slice(1, Math.min(4, columns.length)));
        event.target.value = null;
      },
      error: (error) => {
        alert(`Error parsing CSV: ${error.message}`);
      }
    });
  };

  // Delete timeseries
  const handleDelete = async (id) => {
    if (await confirmAction({ title: 'Delete this time series?', message: 'Technologies that reference its columns will need a new source.', details: timeSeries.find(ts => ts.id === id)?.name })) {
      setTimeSeries(timeSeries.filter(ts => ts.id !== id));
      if (selectedTimeSeries?.id === id) {
        setSelectedTimeSeries(null);
        setSelectedColumns([]);
      }
    }
  };

  // Download timeseries as CSV
  const handleDownload = (ts) => {
    const csv = Papa.unparse(ts.data);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = ts.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Toggle column selection for graphing
  const toggleColumn = (column) => {
    if (selectedColumns.includes(column)) {
      setSelectedColumns(selectedColumns.filter(c => c !== column));
    } else {
      setSelectedColumns([...selectedColumns, column]);
    }
  };

  // Update point value by dragging or manual input
  const updatePointValue = (seriesName, dataIndex, newValue) => {
    const originalIndex = filteredIndices[dataIndex] ?? dataIndex;
    const newData = [...selectedTimeSeries.data];
    newData[originalIndex][seriesName] = parseFloat(newValue) || 0;
    
    // Recalculate statistics
    const columns = selectedTimeSeries.columns;
    const statistics = {};
    columns.forEach(col => {
      const values = newData.map(row => parseFloat(row[col])).filter(v => !isNaN(v));
      if (values.length > 0) {
        statistics[col] = {
          min: Math.min(...values),
          max: Math.max(...values),
          mean: values.reduce((a, b) => a + b, 0) / values.length,
          sum: values.reduce((a, b) => a + b, 0)
        };
      }
    });

    // Update the timeseries
    const updatedTimeSeries = {
      ...selectedTimeSeries,
      data: newData,
      statistics: statistics,
      modified: true,
      lastModified: new Date().toISOString()
    };

    // Update in global state
    setTimeSeries(prev => prev.map(ts => 
      ts.id === selectedTimeSeries.id ? updatedTimeSeries : ts
    ));

    setSelectedTimeSeries(updatedTimeSeries);
  };

  // Export modified data as CSV
  const exportModifiedData = () => {
    const csv = Papa.unparse(selectedTimeSeries.data);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedTimeSeries.fileName;
    a.click();
    URL.revokeObjectURL(url);
    showNotification('CSV exported successfully!', 'success');
  };

  // Get date/time column (always the first column)
  const getDateColumn = (ts) => {
    if (!ts || !ts.columns || ts.columns.length === 0) return null;
    // First column is always the date/time column
    return ts.dateColumn || ts.columns[0];
  };

  // Get data columns (all columns except the first one)
  const getDataColumns = (ts) => {
    if (!ts || !ts.columns || ts.columns.length <= 1) return [];
    // Return all columns except the first one (date column)
    return ts.dataColumns || ts.columns.slice(1);
  };

  // Get ECharts option
  const getChartOption = () => {
    if (!selectedTimeSeries || selectedColumns.length === 0) return {};
    const chartData = filteredData.length > 0 ? filteredData : (selectedTimeSeries?.data || []);
    if (!chartData.length) return {};

    const dateCol = getDateColumn(selectedTimeSeries);
    if (!dateCol || !chartData[0]?.[dateCol]) return {};

    const xAxisData = chartData.map(row => row[dateCol]);

    const series = selectedColumns.map(col => {
      // Calliope stores demand as negative; flip to positive for display
      const colVals = chartData.map(row => row[col]).filter(v => v !== undefined && v !== null && v !== '');
      const allNeg = colVals.length > 0 && colVals.every(v => parseFloat(v) <= 0);
      const seriesData = chartData.map((row) => {
        const ts = new Date(row[dateCol]).getTime();
        let val = row[col];
        if (val !== undefined && val !== null) val = parseFloat(val) || 0;
        else val = 0;
        if (allNeg) val = -val;
        return [isNaN(ts) ? 0 : ts, val];
      });
      
      return {
        name: col + (allNeg ? ' (↑abs)' : ''),
        type: chartType,
        data: seriesData,
        smooth: chartType === 'line',
        showSymbol: true,
        symbolSize: chartData.length > 500 ? 4 : chartData.length > 100 ? 6 : 8,
        itemStyle: { cursor: 'move' },
        lineStyle: chartType === 'line' ? { width: 1.5 } : undefined,
      };
    });

    return {
      title: {
        text: selectedTimeSeries.name,
        left: 'center',
        textStyle: {
          fontSize: 18,
          fontWeight: 'bold'
        }
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        formatter: (paramsArr) => {
          const p = Array.isArray(paramsArr) ? paramsArr[0] : paramsArr;
          const rowDate = xAxisData[p.dataIndex] ?? '';
          const lines = (Array.isArray(paramsArr) ? paramsArr : [paramsArr])
            .map(q => `${q.marker}${q.seriesName}: <b>${typeof q.value[1] === 'number' ? q.value[1].toFixed(2) : q.value[1]}</b>`)
            .join('<br/>');
          return `<span style="font-size:10px;color:rgb(var(--c-slate-500))">${rowDate}</span><br/>${lines}`;
        }
      },
      legend: {
        data: selectedColumns,
        top: 40,
        left: 'center'
      },
      grid: {
        left: '3%',
        right: '4%',
        bottom: '10%',
        top: 100,
        containLabel: true
      },
      toolbox: {
        feature: {
          dataZoom: {
            yAxisIndex: 'none'
          },
          restore: {},
          saveAsImage: {}
        }
      },
      xAxis: {
        type: 'time',
        boundaryGap: chartType === 'bar' ? ['5%', '5%'] : false,
        axisLabel: {
          fontSize: 10,
          color: '#64748b',
          hideOverlap: true,
          formatter: {
            year: '{yyyy}',
            month: '{MMM} {yyyy}',
            day: '{d} {MMM}',
            hour: '{HH}:00\n{d}/{M}',
            minute: '{HH}:{mm}',
            second: '{HH}:{mm}:{ss}',
          }
        },
        splitLine: { lineStyle: { color: '#f1f5f9' } },
      },
      yAxis: {
        type: 'value',
        name: 'Value',
        nameLocation: 'middle',
        nameGap: 50,
        axisLabel: { formatter: '{value}', fontSize: 10, color: '#64748b' },
        splitLine: { lineStyle: { color: '#f1f5f9' } },
      },
      dataZoom: [
        {
          type: 'inside',
          start: 0,
          end: 100
        },
        {
          start: 0,
          end: 100
        }
      ],
      series: series
    };
  };

  // Update the dataTableConfig for a data_table entry
  const updateDataTableConfig = (id, patch) => {
    setTimeSeries(timeSeries.map(ts => {
      if (ts.id !== id) return ts;
      const cfg = { ...(ts.dataTableConfig || {}), ...patch };
      const updated = { ...ts, dataTableConfig: cfg };
      if (selectedTimeSeries?.id === id) setSelectedTimeSeries(updated);
      return updated;
    }));
  };

  // Add a key to add_dims for the selected data table
  const addDim = (id) => {
    const ts = timeSeries.find(t => t.id === id);
    if (!ts) return;
    const cfg = ts.dataTableConfig || {};
    const add_dims = { ...(cfg.add_dims || {}), '': '' };
    updateDataTableConfig(id, { add_dims });
  };

  // Generated-demand entries (osm_substation_demand) carry a demandConfig so they
  // can be regenerated when the model dates/resolution change. Flag staleness by
  // comparing the row count to the expected number of timesteps.
  // The model's run window (shared with the Run page / Scenario Studio) + its resolution.
  const runCalendar = useMemo(() => {
    if (!currentModel) return null;
    const own = timeSeries.filter(ts => ts.modelId === currentModel.id);
    const { startDate, endDate } = modelTimeWindow(currentModel, own);
    return { ...(currentModel.metadata?.modelConfig || {}), startDate, endDate };
  }, [currentModel, timeSeries]);

  const demandMeta = useMemo(() => {
    const dc = selectedTimeSeries?.demandConfig;
    if (!dc) return null;
    const mc = runCalendar || {};
    const expected = expectedTimestepCount({
      start: mc.startDate, end: mc.endDate, resolution: mc.resolution || dc.resolution || '60min',
    });
    const rows = selectedTimeSeries.data?.length || 0;
    return { expected, rows, stale: expected > 0 && rows !== expected, source: dc.source };
  }, [selectedTimeSeries, runCalendar]);

  const handleRegenerateDemand = async () => {
    const mc = runCalendar;
    if (!selectedTimeSeries?.demandConfig || !mc) return;
    setRegeneratingDemand(true);
    try {
      const updated = await regenerateDemandSeries(selectedTimeSeries, mc);
      const key = updated.fileName || updated.name;
      setTimeSeries(prev => prev.map(ts => ((ts.fileName || ts.name) === key ? updated : ts)));
      setSelectedTimeSeries(updated);
    } finally {
      setRegeneratingDemand(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen bg-gray-50">
      <div className="flex flex-wrap items-center gap-3 border-b border-black/15 bg-white px-6 py-4">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-slate-900">
            Time Series
            {modelTimeSeries.length > 0 && (
              <span className="bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600" title={`${modelTimeSeries.length} file${modelTimeSeries.length === 1 ? '' : 's'}`}>{modelTimeSeries.length}</span>
            )}
          </h1>
          <p className="text-xs text-slate-500">Demand profiles and resource availability used by your model</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <SaveBar label="Time Series" inline />
          <span className="mx-1 h-6 w-px bg-black/10" />
          <button
            onClick={() => setShowGuide(v => !v)}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium  transition-colors ${
              showGuide ? 'border-black/15 bg-slate-50 text-slate-900' : 'border-black/15 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FiFileText size={14} /> File format
          </button>
          <label data-fix={fixKey('timeseries-upload')} className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-black px-3 text-[13px] font-semibold text-white  transition-colors hover:bg-black/80">
            <FiUpload size={14} />
            Upload CSV
            <input type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>
      </div>

      <div className="flex-1 overflow-hidden flex flex-col">
        {modelTimeSeries.length > 0 && (
          <div className="border-b border-black/15 bg-white px-6 py-3">
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {modelTimeSeries.map(ts => {
                const sel = selectedTimeSeries?.id === ts.id;
                return (
                  <div
                    key={ts.id}
                    data-fix={fixKey('timeseries', ts.id)}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedTimeSeries(ts);
                      const dataColumns = getDataColumns(ts);
                      setSelectedColumns(dataColumns.slice(0, Math.min(5, dataColumns.length)));
                    }}
                    title={`${ts.fileName} - ${ts.rowCount} rows, ${ts.columns?.length} columns`}
                    className={`group flex w-60 shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 transition-all ${
                      sel ? 'border-slate-900 bg-black text-white ' : 'border-black/15 bg-white hover:border-black/15 hover:'
                    }`}
                  >
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${sel ? 'bg-white/15' : 'bg-slate-100 text-slate-500'}`}>
                      {ts.type === 'data_table' ? <FiDatabase size={14} /> : <FiTrendingUp size={14} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">{ts.name}</span>
                      <span className={`block truncate text-[11px] ${sel ? 'text-white/60' : 'text-slate-500'}`}>
                        {ts.type === 'data_table' ? 'Data table' : 'Time series'} · {ts.rowCount} × {Math.max(0, (ts.columns?.length || 1) - 1)}
                        {ts.source === 'template' ? ' · template' : ''}{ts.modified ? ' · edited' : ''}
                      </span>
                    </span>
                    <span className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDownload(ts); }}
                        className={`grid h-6 w-6 place-items-center rounded-md ${sel ? 'hover:bg-white/15' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-900'}`}
                        title="Download"
                      >
                        <FiDownload size={12} />
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDelete(ts.id); }}
                        className={`grid h-6 w-6 place-items-center rounded-md ${sel ? 'hover:bg-white/15' : 'text-slate-400 hover:bg-red-50 hover:text-red-600'}`}
                        title="Delete"
                      >
                        <FiTrash2 size={12} />
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {showGuide && modelTimeSeries.length > 0 && (
          <div className="border-b border-black/15 bg-slate-50 px-6 py-5">
            <TimeSeriesGuide onFile={uploadFile} compact />
          </div>
        )}

        {/* Main Content - Chart, Data Info and Stats */}
        <div className="flex-1 overflow-hidden">
          {!selectedTimeSeries ? (
            <div className="h-full overflow-y-auto px-6 py-8">
              {loading ? (
                <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-black/15 border-t-slate-700" /> Loading…
                </div>
              ) : modelTimeSeries.length === 0 ? (
                <div className="mx-auto max-w-6xl">
                  <h2 className="text-lg font-semibold text-slate-900">Add your first time series</h2>
                  <p className="mb-5 text-sm text-slate-500">Upload a CSV with hourly demand or resource data. Here is the format TEMPO expects.</p>
                  <TimeSeriesGuide onFile={uploadFile} />
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-500"><FiBarChart2 size={20} /></div>
                  <p className="text-sm font-semibold text-slate-800">Select a file to visualise</p>
                  <p className="mt-1 text-sm text-slate-500">Pick one of the files above, or upload a new CSV.</p>
                </div>
              )}
            </div>
          ) : (
            <div className="h-full flex flex-col">
              {/* Data Info - Above Graph */}
              <div className="bg-white border-b border-black/15 px-4 py-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs">
                    <FiFileText size={12} />
                    <span className="font-semibold text-slate-800">{selectedTimeSeries.name}</span>
                    {selectedTimeSeries.modified && (
                      <span className="px-1.5 py-0.5 text-[9px] bg-gray-100 text-gray-800 rounded">Modified</span>
                    )}
                    <span className="text-slate-500">•</span>
                    <span className="text-slate-600">{getDateColumn(selectedTimeSeries)}</span>
                    <span className="text-slate-500">•</span>
                    <span className="text-slate-600">{selectedTimeSeries.rowCount} rows</span>
                    <span className="text-slate-500">•</span>
                    <span className="text-slate-600">{getDataColumns(selectedTimeSeries).length} columns</span>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={exportModifiedData}
                      className="px-2 py-1 text-[11px] bg-black text-white rounded hover:bg-black/80 transition-colors flex items-center gap-1"
                    >
                      <FiDownload size={10} />
                      Export
                    </button>
                  </div>
                </div>

              </div>

              {/* Generated-demand banner: regenerate against current model dates/resolution */}
              {demandMeta && (
                <div className={`px-4 py-1.5 border-b flex items-center justify-between gap-2 ${demandMeta.stale ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-black/15'}`}>
                  <span className={`text-[11px] ${demandMeta.stale ? 'text-amber-700' : 'text-slate-500'}`}>
                    {demandMeta.stale
                      ? `Demand series out of date — ${demandMeta.rows} rows vs ${demandMeta.expected} model timesteps. Regenerate to match.`
                      : `Generated demand series (${demandMeta.source || 'synthetic'}). Regenerate after changing model dates or resolution.`}
                  </span>
                  <button
                    onClick={handleRegenerateDemand} disabled={regeneratingDemand}
                    className={`px-2 py-1 text-[11px] rounded text-white disabled:opacity-60 flex items-center gap-1 ${demandMeta.stale ? 'bg-amber-500 hover:bg-amber-600' : 'bg-slate-600 hover:bg-slate-700'}`}
                  >
                    <FiClock size={10} />
                    {regeneratingDemand ? 'Regenerating…' : 'Regenerate from demandlib'}
                  </button>
                </div>
              )}

              {/* Data Table type: show DataTablePanel instead of chart */}
              {selectedTimeSeries.type === 'data_table' && (
                <div className="flex-1 overflow-hidden">
                  <DataTablePanel ts={selectedTimeSeries} updateDataTableConfig={updateDataTableConfig} addDim={addDim} />
                </div>
              )}

              {/* Chart and Stats Side by Side — only for timeseries type */}
              {selectedTimeSeries.type !== 'data_table' && <div className="flex-1 flex overflow-hidden">
                {/* Chart Section - Left Side */}
                <TimeSeriesChart
                  filteredData={filteredData}
                  chartRef={chartRef}
                  chartType={chartType}
                  dragStateRef={dragStateRef}
                  editPopup={editPopup}
                  getChartOption={getChartOption}
                  getDateColumn={getDateColumn}
                  isDragging={isDragging}
                  selectedColumns={selectedColumns}
                  selectedTimeSeries={selectedTimeSeries}
                  setChartType={setChartType}
                  setEditPopup={setEditPopup}
                  setIsDragging={setIsDragging}
                  updatePointValue={updatePointValue}
                />

                {/* Filter + Columns + Stats Sidebar */}
                <TimeSeriesFilterSidebar
                  colSearch={colSearch}
                  getDataColumns={getDataColumns}
                  selectedColumns={selectedColumns}
                  selectedTimeSeries={selectedTimeSeries}
                  setColSearch={setColSearch}
                  setSelectedColumns={setSelectedColumns}
                  setShowStats={setShowStats}
                  setViewCustomEnd={setViewCustomEnd}
                  setViewCustomStart={setViewCustomStart}
                  setViewMode={setViewMode}
                  setViewMonth={setViewMonth}
                  setViewResolution={setViewResolution}
                  setViewSeason={setViewSeason}
                  showStats={showStats}
                  toggleColumn={toggleColumn}
                  viewCustomEnd={viewCustomEnd}
                  viewCustomStart={viewCustomStart}
                  viewMode={viewMode}
                  viewMonth={viewMonth}
                  viewResolution={viewResolution}
                  viewSeason={viewSeason}
                />
              </div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TimeSeries;
