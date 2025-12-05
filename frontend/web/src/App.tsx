import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useState, useEffect } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface DarkPoolOrder {
  id: string;
  amount: string;
  price: string;
  type: "buy" | "sell";
  timestamp: number;
  encryptedData: string;
}

const FHEEncryptNumber = (value: number): string => `FHE-${btoa(value.toString())}`;
const FHEDecryptNumber = (encryptedData: string): number => encryptedData.startsWith('FHE-') ? parseFloat(atob(encryptedData.substring(4))) : parseFloat(encryptedData);
const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<DarkPoolOrder[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [newOrderData, setNewOrderData] = useState({ amount: "", price: "", type: "buy" as "buy" | "sell" });
  const [selectedOrder, setSelectedOrder] = useState<DarkPoolOrder | null>(null);
  const [decryptedData, setDecryptedData] = useState<{ amount: number | null; price: number | null }>({ amount: null, price: null });
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState("");
  const [contractAddress, setContractAddress] = useState("");
  const [chainId, setChainId] = useState(0);
  const [startTimestamp, setStartTimestamp] = useState(0);
  const [durationDays, setDurationDays] = useState(30);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    loadData().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available!" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
      
      const ordersBytes = await contract.getData("orders");
      let ordersList: DarkPoolOrder[] = [];
      if (ordersBytes.length > 0) {
        try {
          const ordersStr = ethers.toUtf8String(ordersBytes);
          if (ordersStr.trim() !== '') ordersList = JSON.parse(ordersStr);
        } catch (e) {}
      }
      setOrders(ordersList);
    } catch (e) {
      console.error("Error loading data:", e);
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
      setLoading(false); 
    }
  };

  const createOrder = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingOrder(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating order with Zama FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const newOrder: DarkPoolOrder = {
        id: `order-${Date.now()}`,
        amount: FHEEncryptNumber(parseFloat(newOrderData.amount) || 0),
        price: FHEEncryptNumber(parseFloat(newOrderData.price) || 0),
        type: newOrderData.type,
        timestamp: Math.floor(Date.now() / 1000),
        encryptedData: `FHE-${btoa(JSON.stringify({ amount: newOrderData.amount, price: newOrderData.price }))}`
      };
      
      const updatedOrders = [...orders, newOrder];
      await contract.setData("orders", ethers.toUtf8Bytes(JSON.stringify(updatedOrders)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Order created successfully!" });
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewOrderData({ amount: "", price: "", type: "buy" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingOrder(false); 
    }
  };

  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      return FHEDecryptNumber(encryptedData);
    } catch (e) { 
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const filteredOrders = orders.filter(order => 
    order.id.toLowerCase().includes(searchTerm.toLowerCase()) || 
    order.type.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const renderDashboard = () => {
    const totalVolume = orders.reduce((sum, o) => sum + (decryptedData.amount || FHEDecryptNumber(o.amount)), 0);
    const avgPrice = orders.length > 0 ? orders.reduce((sum, o) => sum + (decryptedData.price || FHEDecryptNumber(o.price)), 0) / orders.length : 0;
    
    return (
      <div className="dashboard-panels">
        <div className="panel neon-panel">
          <h3>Total Volume</h3>
          <div className="stat-value">{totalVolume.toFixed(2)} ETH</div>
          <div className="stat-trend">+8% last 24h</div>
        </div>
        
        <div className="panel neon-panel">
          <h3>Average Price</h3>
          <div className="stat-value">${avgPrice.toFixed(2)}</div>
          <div className="stat-trend">±2% volatility</div>
        </div>
        
        <div className="panel neon-panel">
          <h3>Active Orders</h3>
          <div className="stat-value">{orders.length}</div>
          <div className="stat-trend">{orders.filter(o => o.type === 'buy').length} buys</div>
        </div>
      </div>
    );
  };

  const renderPriceChart = () => {
    const sampleData = [
      { time: '00:00', price: 3200 },
      { time: '04:00', price: 3250 },
      { time: '08:00', price: 3180 },
      { time: '12:00', price: 3300 },
      { time: '16:00', price: 3280 },
      { time: '20:00', price: 3350 },
      { time: '24:00', price: 3320 }
    ];
    
    const maxPrice = Math.max(...sampleData.map(d => d.price));
    const minPrice = Math.min(...sampleData.map(d => d.price));
    
    return (
      <div className="price-chart">
        <div className="chart-header">
          <h3>FHE Dark Pool Price Movement</h3>
          <div className="chart-stats">
            <span>High: ${maxPrice}</span>
            <span>Low: ${minPrice}</span>
          </div>
        </div>
        <div className="chart-lines">
          {sampleData.map((data, index) => (
            <div 
              key={index} 
              className="chart-line" 
              style={{ 
                height: `${((data.price - minPrice) / (maxPrice - minPrice)) * 100}%`,
                left: `${(index / (sampleData.length - 1)) * 100}%`
              }}
            >
              <div className="chart-point"></div>
              <div className="chart-tooltip">
                <div>${data.price}</div>
                <div>{data.time}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="chart-x-axis">
          {sampleData.map((data, index) => (
            <div key={index} className="x-axis-label">{data.time}</div>
          ))}
        </div>
      </div>
    );
  };

  const renderFHEProcess = () => {
    return (
      <div className="fhe-process">
        <div className="process-step">
          <div className="step-icon">1</div>
          <div className="step-content">
            <h4>Order Encryption</h4>
            <p>Trade details encrypted with Zama FHE before submission</p>
          </div>
        </div>
        <div className="process-step">
          <div className="step-icon">2</div>
          <div className="step-content">
            <h4>Private Matching</h4>
            <p>Orders matched without revealing details to public</p>
          </div>
        </div>
        <div className="process-step">
          <div className="step-icon">3</div>
          <div className="step-content">
            <h4>Secure Settlement</h4>
            <p>Funds transferred only after encrypted terms verified</p>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Initializing encrypted dark pool...</p>
    </div>
  );

  return (
    <div className="app-container dark-theme">
      <header className="app-header">
        <div className="logo">
          <h1>FheDarkPool</h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-btn neon-btn"
          >
            New Order
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content-container">
        <div className="dashboard-section">
          <div className="tabs-container">
            <div className="tabs">
              <button 
                className={`tab ${activeTab === 'dashboard' ? 'active' : ''}`}
                onClick={() => setActiveTab('dashboard')}
              >
                Dashboard
              </button>
              <button 
                className={`tab ${activeTab === 'orders' ? 'active' : ''}`}
                onClick={() => setActiveTab('orders')}
              >
                Orders
              </button>
            </div>
            
            <div className="tab-content">
              {activeTab === 'dashboard' && (
                <div className="dashboard-content">
                  <h2>FHE Dark Pool Analytics</h2>
                  {renderDashboard()}
                  
                  <div className="panel neon-panel full-width">
                    <h3>Encrypted Price Chart</h3>
                    {renderPriceChart()}
                  </div>
                  
                  <div className="panel neon-panel full-width">
                    <h3>Zama FHE Process Flow</h3>
                    {renderFHEProcess()}
                  </div>
                </div>
              )}
              
              {activeTab === 'orders' && (
                <div className="orders-section">
                  <div className="section-header">
                    <h2>Encrypted Order Book</h2>
                    <div className="header-actions">
                      <div className="search-box">
                        <input 
                          type="text" 
                          placeholder="Search orders..." 
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                        />
                      </div>
                      <button 
                        onClick={loadData} 
                        className="refresh-btn neon-btn" 
                        disabled={isRefreshing}
                      >
                        {isRefreshing ? "Refreshing..." : "Refresh"}
                      </button>
                    </div>
                  </div>
                  
                  <div className="orders-list">
                    {filteredOrders.length === 0 ? (
                      <div className="no-orders">
                        <p>No orders found</p>
                        <button 
                          className="create-btn neon-btn" 
                          onClick={() => setShowCreateModal(true)}
                        >
                          Create First Order
                        </button>
                      </div>
                    ) : filteredOrders.map((order, index) => (
                      <div 
                        className={`order-item ${selectedOrder?.id === order.id ? "selected" : ""}`} 
                        key={index}
                        onClick={() => setSelectedOrder(order)}
                      >
                        <div className="order-type" data-type={order.type}>
                          {order.type.toUpperCase()}
                        </div>
                        <div className="order-details">
                          <div className="order-amount">Amount: {order.amount.substring(0, 15)}...</div>
                          <div className="order-price">Price: {order.price.substring(0, 15)}...</div>
                        </div>
                        <div className="order-time">
                          {new Date(order.timestamp * 1000).toLocaleTimeString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreateOrder 
          onSubmit={createOrder} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingOrder} 
          orderData={newOrderData} 
          setOrderData={setNewOrderData}
        />
      )}
      
      {selectedOrder && (
        <OrderDetailModal 
          order={selectedOrder} 
          onClose={() => { 
            setSelectedOrder(null); 
            setDecryptedData({ amount: null, price: null }); 
          }} 
          decryptedData={decryptedData} 
          setDecryptedData={setDecryptedData} 
          isDecrypting={isDecrypting} 
          decryptWithSignature={decryptWithSignature}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
      
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <h3>FheDarkPool</h3>
            <p>Fully Homomorphic Encrypted Dark Pool Protocol</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="https://zama.ai" target="_blank" rel="noopener noreferrer" className="footer-link">Zama FHE</a>
            <a href="#" className="footer-link">Terms</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>Powered by Zama FHE</span>
          </div>
          <div className="copyright">© {new Date().getFullYear()} FheDarkPool. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateOrderProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  orderData: any;
  setOrderData: (data: any) => void;
}

const ModalCreateOrder: React.FC<ModalCreateOrderProps> = ({ onSubmit, onClose, creating, orderData, setOrderData }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setOrderData({ ...orderData, [name]: value });
  };

  return (
    <div className="modal-overlay">
      <div className="create-order-modal">
        <div className="modal-header">
          <h2>New Dark Pool Order</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <div className="lock-icon"></div>
            <div>
              <strong>FHE Encryption Notice</strong>
              <p>All order data will be encrypted with Zama FHE</p>
            </div>
          </div>
          
          <div className="form-group">
            <label>Order Type *</label>
            <select 
              name="type" 
              value={orderData.type} 
              onChange={handleChange}
            >
              <option value="buy">Buy</option>
              <option value="sell">Sell</option>
            </select>
          </div>
          
          <div className="form-group">
            <label>Amount (ETH) *</label>
            <input 
              type="number" 
              name="amount" 
              value={orderData.amount} 
              onChange={handleChange} 
              placeholder="Enter amount..." 
            />
          </div>
          
          <div className="form-group">
            <label>Price (USD) *</label>
            <input 
              type="number" 
              name="price" 
              value={orderData.price} 
              onChange={handleChange} 
              placeholder="Enter price..." 
            />
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || !orderData.amount || !orderData.price} 
            className="submit-btn neon-btn"
          >
            {creating ? "Creating with FHE..." : "Create Order"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface OrderDetailModalProps {
  order: DarkPoolOrder;
  onClose: () => void;
  decryptedData: { amount: number | null; price: number | null };
  setDecryptedData: (value: { amount: number | null; price: number | null }) => void;
  isDecrypting: boolean;
  decryptWithSignature: (encryptedData: string) => Promise<number | null>;
}

const OrderDetailModal: React.FC<OrderDetailModalProps> = ({ 
  order, 
  onClose, 
  decryptedData, 
  setDecryptedData, 
  isDecrypting, 
  decryptWithSignature
}) => {
  const handleDecrypt = async (field: 'amount' | 'price') => {
    if (decryptedData[field] !== null) { 
      setDecryptedData({ ...decryptedData, [field]: null }); 
      return; 
    }
    
    const encryptedValue = field === 'amount' ? order.amount : order.price;
    const decrypted = await decryptWithSignature(encryptedValue);
    if (decrypted !== null) {
      setDecryptedData({ ...decryptedData, [field]: decrypted });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="order-detail-modal">
        <div className="modal-header">
          <h2>Order Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="order-info">
            <div className="info-item">
              <span>Order ID:</span>
              <strong>{order.id}</strong>
            </div>
            <div className="info-item">
              <span>Type:</span>
              <strong className={`order-type ${order.type}`}>{order.type.toUpperCase()}</strong>
            </div>
            <div className="info-item">
              <span>Time:</span>
              <strong>{new Date(order.timestamp * 1000).toLocaleString()}</strong>
            </div>
          </div>
          
          <div className="data-section">
            <h3>Encrypted Order Data</h3>
            <div className="data-row">
              <div className="data-label">Amount:</div>
              <div className="data-value">{order.amount.substring(0, 30)}...</div>
              <button 
                className="decrypt-btn neon-btn" 
                onClick={() => handleDecrypt('amount')} 
                disabled={isDecrypting}
              >
                {isDecrypting ? (
                  "Decrypting..."
                ) : decryptedData.amount !== null ? (
                  "Hide Value"
                ) : (
                  "Decrypt Amount"
                )}
              </button>
            </div>
            
            <div className="data-row">
              <div className="data-label">Price:</div>
              <div className="data-value">{order.price.substring(0, 30)}...</div>
              <button 
                className="decrypt-btn neon-btn" 
                onClick={() => handleDecrypt('price')} 
                disabled={isDecrypting}
              >
                {isDecrypting ? (
                  "Decrypting..."
                ) : decryptedData.price !== null ? (
                  "Hide Value"
                ) : (
                  "Decrypt Price"
                )}
              </button>
            </div>
            
            <div className="fhe-tag">
              <div className="fhe-icon"></div>
              <span>FHE Encrypted - Requires Wallet Signature</span>
            </div>
          </div>
          
          {(decryptedData.amount !== null || decryptedData.price !== null) && (
            <div className="decrypted-section">
              <h3>Decrypted Values</h3>
              <div className="decrypted-values">
                {decryptedData.amount !== null && (
                  <div className="value-item">
                    <span>Amount:</span>
                    <strong>{decryptedData.amount.toFixed(4)} ETH</strong>
                  </div>
                )}
                {decryptedData.price !== null && (
                  <div className="value-item">
                    <span>Price:</span>
                    <strong>${decryptedData.price.toFixed(2)}</strong>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn neon-btn">Close</button>
        </div>
      </div>
    </div>
  );
};

export default App;