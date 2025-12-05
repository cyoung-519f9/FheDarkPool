pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract FheDarkPoolFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    address public owner;
    mapping(address => bool) public isProvider;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;
    bool public paused;
    uint256 public cooldownSeconds;
    uint256 public currentBatchId;
    bool public batchOpen;

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    // Encrypted Order Book
    struct EncryptedOrder {
        euint32 price; // Encrypted price
        euint32 quantity; // Encrypted quantity
        euint32 userId; // Encrypted user identifier
    }
    EncryptedOrder[] public encryptedOrders;

    // Encrypted Matched Trade (example structure for results)
    struct EncryptedMatchedTrade {
        euint32 price; // Encrypted execution price
        euint32 quantity; // Encrypted execution quantity
        euint32 buyerId; // Encrypted buyer ID
        euint32 sellerId; // Encrypted seller ID
    }
    EncryptedMatchedTrade[] public encryptedMatchedTrades;


    // Custom Errors
    error NotOwner();
    error NotProvider();
    error Paused();
    error CooldownActive();
    error BatchNotOpen();
    error InvalidCooldown();
    error ReplayAttempt();
    error StateMismatch();
    error InvalidProof();
    error NotInitialized();

    // Events
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event Paused(address account);
    event Unpaused(address account);
    event CooldownSecondsSet(uint256 oldCooldown, uint256 newCooldown);
    event BatchOpened(uint256 batchId);
    event BatchClosed(uint256 batchId);
    event OrderSubmitted(address indexed provider, uint256 batchId, uint256 orderId);
    event DecryptionRequested(uint256 indexed requestId, uint256 batchId);
    event DecryptionCompleted(uint256 indexed requestId, uint256 batchId);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    modifier checkSubmissionCooldown() {
        if (block.timestamp < lastSubmissionTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    modifier checkDecryptionCooldown() {
        if (block.timestamp < lastDecryptionRequestTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    constructor() {
        owner = msg.sender;
        isProvider[owner] = true;
        cooldownSeconds = 60; // Default 1 minute cooldown
        currentBatchId = 0;
        batchOpen = false;
        emit ProviderAdded(owner);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        address previousOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(previousOwner, newOwner);
    }

    function addProvider(address provider) external onlyOwner {
        if (!isProvider[provider]) {
            isProvider[provider] = true;
            emit ProviderAdded(provider);
        }
    }

    function removeProvider(address provider) external onlyOwner {
        if (isProvider[provider]) {
            isProvider[provider] = false;
            emit ProviderRemoved(provider);
        }
    }

    function pause() external onlyOwner whenNotPaused {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) external onlyOwner {
        if (newCooldownSeconds == 0) revert InvalidCooldown();
        uint256 oldCooldown = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSecondsSet(oldCooldown, newCooldownSeconds);
    }

    function openBatch() external onlyOwner whenNotPaused {
        currentBatchId++;
        batchOpen = true;
        emit BatchOpened(currentBatchId);
    }

    function closeBatch() external onlyOwner whenNotPaused {
        batchOpen = false;
        emit BatchClosed(currentBatchId);
    }

    function submitEncryptedOrder(
        euint32 _encryptedPrice,
        euint32 _encryptedQuantity,
        euint32 _encryptedUserId
    ) external onlyProvider whenNotPaused checkSubmissionCooldown {
        if (!batchOpen) revert BatchNotOpen();

        _initIfNeeded(_encryptedPrice);
        _initIfNeeded(_encryptedQuantity);
        _initIfNeeded(_encryptedUserId);

        encryptedOrders.push(EncryptedOrder(_encryptedPrice, _encryptedQuantity, _encryptedUserId));
        lastSubmissionTime[msg.sender] = block.timestamp;

        emit OrderSubmitted(msg.sender, currentBatchId, encryptedOrders.length - 1);
    }

    function requestTradeSettlement(uint256 orderId1, uint256 orderId2) external onlyProvider whenNotPaused checkDecryptionCooldown {
        if (orderId1 >= encryptedOrders.length || orderId2 >= encryptedOrders.length) revert(); // Invalid order ID

        EncryptedOrder memory order1 = encryptedOrders[orderId1];
        EncryptedOrder memory order2 = encryptedOrders[orderId2];

        _requireInitialized(order1.price);
        _requireInitialized(order1.quantity);
        _requireInitialized(order1.userId);
        _requireInitialized(order2.price);
        _requireInitialized(order2.quantity);
        _requireInitialized(order2.userId);

        // Simplified matching logic: Assume order1 is buy, order2 is sell.
        // Real matching would be more complex (e.g., order book traversal, price-time priority).
        // This example just demonstrates FHE operations and decryption flow.

        // 1. Prepare Ciphertexts for decryption (example: just pass through order details for "matching")
        // In a real scenario, this would be the result of complex FHE computations.
        // For this example, we'll "match" by just selecting one order's price and quantity,
        // and both user IDs. This is purely illustrative.
        euint32 encryptedExecutionPrice = order1.price; // Example: use buy order's price
        euint32 encryptedExecutionQuantity = order1.quantity; // Example: use buy order's quantity
        euint32 encryptedBuyerId = order1.userId;
        euint32 encryptedSellerId = order2.userId;

        bytes32[] memory cts = new bytes32[](4);
        cts[0] = FHE.toBytes32(encryptedExecutionPrice);
        cts[1] = FHE.toBytes32(encryptedExecutionQuantity);
        cts[2] = FHE.toBytes32(encryptedBuyerId);
        cts[3] = FHE.toBytes32(encryptedSellerId);

        // 2. Compute State Hash
        bytes32 stateHash = _hashCiphertexts(cts);

        // 3. Request Decryption
        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);

        // 4. Store Context
        decryptionContexts[requestId] = DecryptionContext({
            batchId: currentBatchId,
            stateHash: stateHash,
            processed: false
        });

        lastDecryptionRequestTime[msg.sender] = block.timestamp;
        emit DecryptionRequested(requestId, currentBatchId);
    }

    function myCallback(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        // a. Replay Guard
        if (decryptionContexts[requestId].processed) {
            revert ReplayAttempt();
        }

        // b. State Verification
        // Rebuild cts from storage in the *exact same order* as in requestTradeSettlement
        // This example assumes the last encryptedMatchedTrade is the one being decrypted.
        // A more robust system would store which specific trade corresponds to which requestId.
        // For this example, we'll assume the latest trade is the one.
        if (encryptedMatchedTrades.length == 0) revert(); // No trades to verify

        EncryptedMatchedTrade memory tradeToVerify = encryptedMatchedTrades[encryptedMatchedTrades.length - 1];
        bytes32[] memory currentCts = new bytes32[](4);
        currentCts[0] = FHE.toBytes32(tradeToVerify.price);
        currentCts[1] = FHE.toBytes32(tradeToVerify.quantity);
        currentCts[2] = FHE.toBytes32(tradeToVerify.buyerId);
        currentCts[3] = FHE.toBytes32(tradeToVerify.sellerId);

        bytes32 currentHash = _hashCiphertexts(currentCts);
        if (currentHash != decryptionContexts[requestId].stateHash) {
            revert StateMismatch();
        }

        // c. Proof Verification
        if (!FHE.checkSignatures(requestId, cleartexts, proof)) {
            revert InvalidProof();
        }

        // d. Decode & Finalize
        // Decoding cleartexts would happen here.
        // Example: (uint32 price, uint32 quantity, uint32 buyerId, uint32 sellerId) = abi.decode(cleartexts, (uint32, uint32, uint32, uint32));
        // This decoded data would then be used (e.g., emit an event, update state, etc.)
        // For this example, we just mark as processed.

        decryptionContexts[requestId].processed = true;
        emit DecryptionCompleted(requestId, decryptionContexts[requestId].batchId);
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 v) internal {
        if (!FHE.isInitialized(v)) {
            // Initialize with a default value if not already initialized.
            // The specific value (0 here) depends on the FHE scheme and application logic.
            // This is a placeholder; proper initialization might be more complex.
            v = FHE.asEuint32(0);
        }
    }

    function _initIfNeeded(ebool v) internal {
        if (!FHE.isInitialized(v)) {
            v = FHE.asEbool(false); // Initialize with false
        }
    }

    function _requireInitialized(euint32 v) internal pure {
        if (!FHE.isInitialized(v)) revert NotInitialized();
    }

    function _requireInitialized(ebool v) internal pure {
        if (!FHE.isInitialized(v)) revert NotInitialized();
    }
}