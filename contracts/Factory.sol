//SPDX-License-Identifier: UNLICENSED

// Solidity files have to start with this pragma.
// It will be used by the Solidity compiler to validate its version.
pragma solidity ^0.8.9;

import "hardhat/console.sol";
import "@openzeppelin/contracts/proxy/Clones.sol";
import "./Crowdfunding.sol";

contract Factory {
    
    mapping(address => uint256) public balances;
    mapping(address => string) public usernames;

    address[] public crowdfundingContracts;

    address public template;

    event TokenImported(address indexed user, uint256 amount, uint256 newBalance);
    event CrowdfundingCreated(address indexed crowdfunding, address indexed owner, string description, uint256 meta);

    constructor() {
        template = address(new Crowdfunding());
    }

    modifier onlyRegistered {
        require(bytes(usernames[msg.sender]).length > 0, "You are not registered");
        _;
    }

    function register(string memory username) external {
        require(bytes(username).length > 0, "Username cannot be empty");
        require(bytes(usernames[msg.sender]).length == 0, "You are already registered");
        usernames[msg.sender] = username;
    }

    function importToken(uint256 amount) external onlyRegistered {
        require(amount > 0, "Amount must be greater than zero");
        balances[msg.sender] += amount;

        emit TokenImported(msg.sender, amount, balances[msg.sender]);
    }

    function createCrowdfunding(string memory description, uint256 meta) external onlyRegistered {
        address clone = Clones.clone(template);
        Crowdfunding(clone).initialize(msg.sender, description, meta);

        crowdfundingContracts.push(clone);

        emit CrowdfundingCreated(clone, msg.sender, description, meta);
    }

    function donate(uint256 amount, address crowdfunding) external onlyRegistered {
        require(amount > 0, "Amount must be greater than zero");
        require(balances[msg.sender] >= amount, "Insufficient token balance");
        
        balances[msg.sender] -= amount;
        Crowdfunding(crowdfunding).receiveDonation(msg.sender, amount);
    }

    function refunds(address crowdfunding) external onlyRegistered {
        (address[] memory refundedDonors, uint256[] memory amounts) = Crowdfunding(crowdfunding).prepareRefunds(msg.sender);

        for (uint256 i = 0; i < refundedDonors.length; i++) {
            if (amounts[i] > 0) {
                balances[refundedDonors[i]] += amounts[i];
            }
        }
    }

    function claimFunds(address crowdfunding) external onlyRegistered {
        uint256 amount = Crowdfunding(crowdfunding).withdrawToFactory(msg.sender);
        balances[msg.sender] += amount;
    }
    
    function getCrowdfundingCount() external view returns (uint256) {
        return crowdfundingContracts.length;
    }
}